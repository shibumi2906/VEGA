CREATE TABLE import_jobs (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,actor_id uuid NOT NULL,
 request_key uuid NOT NULL,request_hash text NOT NULL,format text NOT NULL,encoding text NOT NULL,title text NOT NULL,
 original bytea NOT NULL CHECK(octet_length(original) BETWEEN 1 AND 16777216),
 original_hash text GENERATED ALWAYS AS (encode(sha256(original),'hex')) STORED,
 result jsonb NOT NULL,status text NOT NULL CHECK(status IN ('review','committed','cancelled')),
 version integer NOT NULL DEFAULT 1,corrections jsonb NOT NULL DEFAULT '{}',
 committed_work_id uuid,committed_branch_id uuid,committed_revision_id uuid,
 UNIQUE(organization_id,project_id,actor_id,request_key),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,project_id,committed_work_id,committed_branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,committed_work_id,committed_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
ALTER TABLE import_jobs ENABLE ROW LEVEL SECURITY;ALTER TABLE import_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON import_jobs TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON import_jobs TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON import_jobs TO vega_app;
GRANT UPDATE(status,version,corrections,committed_work_id,committed_branch_id,committed_revision_id) ON import_jobs TO vega_app;
CREATE FUNCTION guard_import_review() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.status<>'review' THEN RAISE EXCEPTION 'Import is terminal' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER import_terminal BEFORE UPDATE ON import_jobs FOR EACH ROW EXECUTE FUNCTION guard_import_review();
