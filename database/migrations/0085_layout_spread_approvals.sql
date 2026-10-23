CREATE TABLE layout_spread_approvals (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,layout_revision_id uuid NOT NULL,spread_id uuid NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,project_id,layout_revision_id,spread_id),FOREIGN KEY(organization_id,project_id,layout_revision_id) REFERENCES layout_versions(organization_id,project_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
ALTER TABLE layout_spread_approvals ENABLE ROW LEVEL SECURITY;ALTER TABLE layout_spread_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON layout_spread_approvals TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON layout_spread_approvals TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON layout_spread_approvals TO vega_app;
CREATE TRIGGER immutable_spread_approval BEFORE UPDATE OR DELETE ON layout_spread_approvals FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
