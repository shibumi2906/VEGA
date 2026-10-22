CREATE TABLE adaptation_mappings (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,adaptation_id uuid NOT NULL,profile_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0),entries jsonb NOT NULL,canonical_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,adaptation_id,version),
 FOREIGN KEY(organization_id,project_id,profile_id) REFERENCES adaptation_profiles(organization_id,project_id,id)
);
ALTER TABLE adaptation_mappings ENABLE ROW LEVEL SECURITY;ALTER TABLE adaptation_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON adaptation_mappings TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON adaptation_mappings TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON adaptation_mappings TO vega_app;
CREATE TRIGGER immutable_mapping BEFORE UPDATE OR DELETE ON adaptation_mappings FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
