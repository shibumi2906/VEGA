ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate','studio.export'));
CREATE TABLE studio_exports (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,
 kind text NOT NULL,source_id uuid NOT NULL,format text NOT NULL,document jsonb NOT NULL,
 artifact bytea,artifact_hash text GENERATED ALWAYS AS(encode(sha256(artifact),'hex')) STORED,toolchain jsonb,
 CHECK(artifact IS NULL OR octet_length(artifact) BETWEEN 1 AND 16777216),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
ALTER TABLE studio_exports ENABLE ROW LEVEL SECURITY;ALTER TABLE studio_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON studio_exports TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON studio_exports TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON studio_exports TO vega_app;GRANT UPDATE(artifact,toolchain) ON studio_exports TO vega_app;
CREATE TRIGGER immutable_studio_export BEFORE UPDATE ON studio_exports FOR EACH ROW EXECUTE FUNCTION guard_export_artifact();
