-- Identity gateway is an explicitly trusted pre-authentication boundary, not a content role.
GRANT SELECT ON organizations TO vega_identity;
GRANT SELECT,INSERT,UPDATE ON users,memberships,identity_tokens,auth_sessions,identity_notifications,identity_rate_limits TO vega_identity;
GRANT USAGE ON SCHEMA identity_private TO vega_identity;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA identity_private TO vega_identity;
REVOKE EXECUTE ON FUNCTION identity_private.credential_for(uuid),identity_private.set_credential(uuid,text),identity_private.mfa_factor(uuid),identity_private.mfa_enroll(uuid,text,timestamptz),identity_private.mfa_confirm(uuid,bigint,timestamptz,text[]),identity_private.mfa_use(uuid,bigint,text,timestamptz) FROM vega_app;
-- No identity role privileges on access_grants, service_accounts or any content table.
CREATE FUNCTION public.current_company() RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('vega.organization_id',true),'')::uuid $$;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['users','memberships','identity_tokens','auth_sessions','identity_notifications'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY company_scope ON public.%I TO vega_app,vega_worker USING (organization_id=public.current_company()) WITH CHECK (organization_id=public.current_company())',tab);
  EXECUTE format('CREATE POLICY identity_gateway ON public.%I TO vega_identity USING (true) WITH CHECK (true)',tab);
  EXECUTE format('CREATE POLICY maintenance ON public.%I TO vega_migrator USING (true) WITH CHECK (true)',tab);
 END LOOP;
 FOREACH tab IN ARRAY ARRAY['service_accounts','service_keys','service_audit','access_grants'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY company_scope ON public.%I TO vega_app,vega_worker USING (organization_id=public.current_company()) WITH CHECK (organization_id=public.current_company())',tab);
  EXECUTE format('CREATE POLICY maintenance ON public.%I TO vega_migrator USING (true) WITH CHECK (true)',tab);
 END LOOP;
END $$;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON organizations TO vega_app,vega_worker USING(id=public.current_company());
CREATE POLICY identity_gateway ON organizations TO vega_identity USING(true);
CREATE POLICY maintenance ON organizations TO vega_migrator USING(true) WITH CHECK(true);
CREATE FUNCTION identity_private.service_key_for(p_digest text,p_now timestamptz)
RETURNS TABLE(id uuid,organization_id uuid,account_id uuid,scopes jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT k.id,k.organization_id,k.account_id,k.scopes FROM public.service_keys k
 JOIN public.service_accounts a ON a.id=k.account_id AND a.organization_id=k.organization_id
 WHERE k.token_digest=p_digest AND k.revoked_at IS NULL AND a.revoked_at IS NULL AND k.expires_at>p_now
$$;
REVOKE ALL ON FUNCTION identity_private.service_key_for(text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_private.service_key_for(text,timestamptz) TO vega_app;
