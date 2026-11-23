ALTER TABLE creative_requests ADD COLUMN native_operation jsonb;
CREATE TABLE native_refinements (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 family_key text NOT NULL, source_ref jsonb NOT NULL, before_id uuid NOT NULL,
 before_hash text NOT NULL, before_document jsonb NOT NULL, after_document jsonb NOT NULL,
 paths jsonb NOT NULL, feedback text NOT NULL, warnings jsonb NOT NULL DEFAULT '{}', state text NOT NULL DEFAULT 'proposed' CHECK(state IN ('proposed','accepted','rejected')),
 result_ref jsonb, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(organization_id,project_id,id) REFERENCES creative_requests(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE INDEX native_refinement_family ON native_refinements(organization_id,project_id,family_key,created_at);
ALTER TABLE native_refinements ENABLE ROW LEVEL SECURITY;
ALTER TABLE native_refinements FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON native_refinements TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON native_refinements TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON native_refinements TO vega_app;
GRANT UPDATE(state,result_ref) ON native_refinements TO vega_app;

ALTER TABLE education_keys ADD COLUMN native_order bigint GENERATED ALWAYS AS IDENTITY;
GRANT USAGE,SELECT ON SEQUENCE education_keys_native_order_seq TO vega_app;
