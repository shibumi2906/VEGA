CREATE TABLE ai_story_plans (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,seed_id uuid NOT NULL,
 document jsonb NOT NULL,canonical_hash text NOT NULL,confirmed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,seed_id) REFERENCES project_seeds(organization_id,project_id,id)
);
ALTER TABLE ai_story_plans ENABLE ROW LEVEL SECURITY;ALTER TABLE ai_story_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON ai_story_plans TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON ai_story_plans TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON ai_story_plans TO vega_app;
GRANT UPDATE(confirmed_at) ON ai_story_plans TO vega_app;
