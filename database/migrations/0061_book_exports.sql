ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export'));
CREATE TABLE book_exports (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 revision_id uuid NOT NULL,format text NOT NULL CHECK(format IN ('epub','docx','pdf')),document jsonb NOT NULL,
 artifact bytea,artifact_hash text GENERATED ALWAYS AS(encode(sha256(artifact),'hex')) STORED,toolchain jsonb,
 CHECK(artifact IS NULL OR octet_length(artifact) BETWEEN 1 AND 16777216),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,branch_id,id)
);
ALTER TABLE book_exports ENABLE ROW LEVEL SECURITY;ALTER TABLE book_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON book_exports TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON book_exports TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON book_exports TO vega_app;GRANT UPDATE(artifact,toolchain) ON book_exports TO vega_app;
CREATE TRIGGER immutable_book_export BEFORE UPDATE ON book_exports FOR EACH ROW EXECUTE FUNCTION guard_export_artifact();
