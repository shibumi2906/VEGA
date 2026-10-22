CREATE TABLE book_chapter_approvals (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 revision_id uuid NOT NULL,chapter_id uuid NOT NULL,chapter_hash text NOT NULL,actor_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,work_id,branch_id,revision_id,chapter_id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,branch_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id,chapter_id) REFERENCES node_versions(organization_id,project_id,work_id,revision_id,node_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE book_chapter_approvals ENABLE ROW LEVEL SECURITY;ALTER TABLE book_chapter_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON book_chapter_approvals TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON book_chapter_approvals TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON book_chapter_approvals TO vega_app;
CREATE TRIGGER immutable_book_chapter_approval BEFORE UPDATE OR DELETE ON book_chapter_approvals FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
