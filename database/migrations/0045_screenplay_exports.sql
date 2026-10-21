ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate'));
CREATE TABLE screenplay_exports (
 job_id uuid PRIMARY KEY REFERENCES jobs(id), organization_id uuid NOT NULL,
 project_id uuid NOT NULL, work_id uuid NOT NULL, branch_id uuid NOT NULL, revision_id uuid NOT NULL,
 source_hash text NOT NULL, format text NOT NULL CHECK(format IN ('docx','rtf','txt','json','pdf','csv')),
 document jsonb NOT NULL, artifact bytea, artifact_hash text GENERATED ALWAYS AS (encode(sha256(artifact),'hex')) STORED,
 toolchain jsonb,
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 CHECK(artifact IS NULL OR octet_length(artifact) BETWEEN 1 AND 16777216)
);
ALTER TABLE screenplay_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE screenplay_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON screenplay_exports TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON screenplay_exports TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON screenplay_exports TO vega_app;
GRANT UPDATE(artifact,toolchain) ON screenplay_exports TO vega_app;
CREATE FUNCTION guard_export_artifact() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.artifact IS NOT NULL THEN RAISE EXCEPTION 'Artifact is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER export_immutable BEFORE UPDATE ON screenplay_exports FOR EACH ROW EXECUTE FUNCTION guard_export_artifact();
