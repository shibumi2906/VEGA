-- Only authenticated ciphertext is persisted. Deletion keeps a version tombstone.
CREATE TABLE ai_credentials (
 organization_id uuid PRIMARY KEY REFERENCES organizations(id),
 encrypted_key text,
 version integer NOT NULL CHECK(version > 0),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(encrypted_key IS NULL OR encrypted_key ~ '^v1:[a-f0-9]{24}:[a-f0-9]{32}:[a-f0-9]+$')
);
ALTER TABLE ai_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON ai_credentials TO vega_app
 USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON ai_credentials TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON ai_credentials TO vega_app;
GRANT UPDATE(encrypted_key,version,updated_by,updated_at) ON ai_credentials TO vega_app;

CREATE FUNCTION capture_ai_credential_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $$ BEGIN
 INSERT INTO public.audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id)
 VALUES(NEW.organization_id,'user',NEW.updated_by,
 CASE WHEN NEW.encrypted_key IS NULL THEN 'ai.credential.removed' ELSE 'ai.credential.saved' END,
 'service_key',NEW.organization_id,'allow',
 coalesce(nullif(current_setting('vega.correlation_id',true),''),gen_random_uuid()::text));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION capture_ai_credential_audit() FROM PUBLIC;
CREATE TRIGGER ai_credential_audit AFTER INSERT OR UPDATE ON ai_credentials
 FOR EACH ROW EXECUTE FUNCTION capture_ai_credential_audit();
