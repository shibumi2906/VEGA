ALTER TABLE audit_events DROP CONSTRAINT audit_events_target_kind_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_target_kind_check CHECK(target_kind IN ('session','grant','project','service_key','account'));
CREATE OR REPLACE FUNCTION capture_platform_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $$
DECLARE org uuid; principal uuid; target uuid; kind text; event text; corr text; p_kind text='user'; p_outcome text='allow';
BEGIN
 IF TG_TABLE_NAME='service_audit' THEN
  org=NEW.organization_id;principal=NEW.principal_id;target=NEW.target_id;kind='service_key';event=NEW.action;p_kind=NEW.principal_kind;p_outcome=NEW.outcome;
 ELSIF TG_TABLE_NAME='auth_sessions' THEN
  org=NEW.organization_id;principal=NEW.user_id;target=NEW.id;kind='session';event='identity.login';
 ELSIF TG_TABLE_NAME='access_grants' THEN
  IF TG_OP='DELETE' THEN org=OLD.organization_id;target=OLD.id; ELSE org=NEW.organization_id;target=NEW.id; END IF;
  principal=nullif(current_setting('vega.actor_id',true),'')::uuid;kind='grant';event=CASE WHEN TG_OP='DELETE' THEN 'access.revoked' ELSE 'access.created' END;
 ELSIF TG_TABLE_NAME='projects' THEN
  org=NEW.organization_id;target=NEW.id;principal=nullif(current_setting('vega.actor_id',true),'')::uuid;kind='project';
  IF TG_OP='INSERT' THEN event='project.created';
  ELSIF OLD.approver_membership_id IS DISTINCT FROM NEW.approver_membership_id THEN event='project.approver_changed';
  ELSIF OLD.status IS DISTINCT FROM NEW.status THEN event='project.status_changed';
  ELSE event='project.updated'; END IF;
 END IF;
 corr=coalesce(nullif(current_setting('vega.correlation_id',true),''),gen_random_uuid()::text);
 INSERT INTO public.audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id)
 VALUES(org,CASE WHEN principal IS NULL THEN 'operator' ELSE p_kind END,principal,event,kind,target,p_outcome,corr);
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE TRIGGER service_audit_capture AFTER INSERT ON service_audit FOR EACH ROW EXECUTE FUNCTION capture_platform_audit();
CREATE FUNCTION identity_private.record_login_failure(p_email text,p_corr text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE org uuid; target uuid;
BEGIN
 SELECT organization_id,id INTO org,target FROM public.users WHERE email_normalized=p_email;
 IF org IS NULL THEN SELECT id INTO org FROM public.organizations WHERE is_primary; target=gen_random_uuid(); END IF;
 IF org IS NOT NULL THEN
  INSERT INTO public.audit_events(organization_id,principal_kind,action,target_kind,target_id,outcome,correlation_id)
  VALUES(org,'anonymous','identity.login_failed','account',target,'deny',p_corr);
 END IF;
END $$;
REVOKE ALL ON FUNCTION identity_private.record_login_failure(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_private.record_login_failure(text,text) TO vega_identity;
