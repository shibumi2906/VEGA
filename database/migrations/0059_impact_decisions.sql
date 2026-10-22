CREATE TABLE impact_decisions (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, report_id uuid NOT NULL,
 request_key uuid NOT NULL, request_hash text NOT NULL, request jsonb NOT NULL, result jsonb NOT NULL,
 actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,request_key),
 FOREIGN KEY(organization_id,project_id,report_id) REFERENCES impact_reports(organization_id,project_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE impact_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE impact_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON impact_decisions TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON impact_decisions TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON impact_decisions TO vega_app;
CREATE TRIGGER immutable_impact_decision BEFORE UPDATE OR DELETE ON impact_decisions FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
ALTER TABLE editorial_tasks ADD COLUMN impact_report_id uuid;
ALTER TABLE editorial_tasks ADD FOREIGN KEY(organization_id,project_id,impact_report_id) REFERENCES impact_reports(organization_id,project_id,id);
ALTER TABLE editorial_tasks DROP CONSTRAINT editorial_tasks_check;
ALTER TABLE editorial_tasks ADD CHECK (
 (impact_report_id IS NOT NULL AND work_id IS NOT NULL AND thread_id IS NULL AND check_id IS NULL AND issue_index IS NULL) OR
 (impact_report_id IS NULL AND ((thread_id IS NOT NULL AND work_id IS NOT NULL AND check_id IS NULL AND issue_index IS NULL) OR (thread_id IS NULL AND check_id IS NOT NULL AND issue_index IS NOT NULL)))
);
