CREATE TABLE creative_context_reviews (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, work_id uuid NOT NULL,
 revision_id uuid NOT NULL, context_hash text NOT NULL CHECK(length(context_hash)=64),
 reviewed_by uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(organization_id,project_id,work_id,revision_id,context_hash),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,reviewed_by) REFERENCES users(organization_id,id)
);
ALTER TABLE creative_context_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE creative_context_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON creative_context_reviews TO vega_app
 USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON creative_context_reviews TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON creative_context_reviews TO vega_app;
