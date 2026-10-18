CREATE TABLE audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id),
 principal_kind text NOT NULL CHECK(principal_kind IN ('user','service','operator','anonymous')),
 principal_id uuid, action text NOT NULL CHECK(action ~ '^[a-z][a-z0-9_.]{1,79}$'),
 target_kind text NOT NULL CHECK(target_kind IN ('session','grant','project')),
 target_id uuid NOT NULL, outcome text NOT NULL CHECK(outcome IN ('allow','deny')),
 correlation_id text NOT NULL CHECK(correlation_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_events_target_time ON audit_events(organization_id,target_id,created_at,id);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON audit_events TO vega_app USING(organization_id=public.current_company());
CREATE POLICY maintenance ON audit_events TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT ON audit_events TO vega_app;
CREATE FUNCTION capture_platform_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $$
DECLARE org uuid; principal uuid; target uuid; kind text; event text; corr text;
BEGIN
 IF TG_TABLE_NAME='auth_sessions' THEN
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
 VALUES(org,CASE WHEN principal IS NULL THEN 'operator' ELSE 'user' END,principal,event,kind,target,'allow',corr);
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION capture_platform_audit() FROM PUBLIC;
CREATE TRIGGER auth_session_audit AFTER INSERT ON auth_sessions FOR EACH ROW EXECUTE FUNCTION capture_platform_audit();
CREATE TRIGGER grant_audit AFTER INSERT OR DELETE ON access_grants FOR EACH ROW EXECUTE FUNCTION capture_platform_audit();
CREATE TRIGGER project_audit AFTER INSERT OR UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION capture_platform_audit();
