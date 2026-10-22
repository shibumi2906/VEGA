CREATE TABLE generation_batches (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 batch_key text NOT NULL CHECK(length(batch_key) BETWEEN 1 AND 100),
 request_hash text NOT NULL, plan_id uuid NOT NULL, quote_id uuid NOT NULL,
 screenplay_job_id uuid NOT NULL, formats jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,batch_key),
 FOREIGN KEY(organization_id,project_id,plan_id) REFERENCES ai_story_plans(organization_id,project_id,id),
 FOREIGN KEY(screenplay_job_id) REFERENCES ai_tasks(job_id),
 FOREIGN KEY(quote_id) REFERENCES ai_quotes(id)
);
ALTER TABLE generation_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE generation_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON generation_batches TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON generation_batches TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON generation_batches TO vega_app;
CREATE TRIGGER immutable_generation_batch BEFORE UPDATE OR DELETE ON generation_batches FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
