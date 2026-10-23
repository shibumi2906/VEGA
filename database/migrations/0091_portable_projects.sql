CREATE TABLE portable_project_imports (
 organization_id uuid NOT NULL,operation_id uuid NOT NULL,project_id uuid NOT NULL,archive_hash text NOT NULL,
 manifest jsonb NOT NULL,id_map jsonb NOT NULL,archive bytea NOT NULL CHECK(octet_length(archive)<=16777216),
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,operation_id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
ALTER TABLE portable_project_imports ENABLE ROW LEVEL SECURITY;ALTER TABLE portable_project_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON portable_project_imports TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON portable_project_imports TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON portable_project_imports TO vega_app;
CREATE TRIGGER immutable_portable_import BEFORE UPDATE OR DELETE ON portable_project_imports FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
