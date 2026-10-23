CREATE TABLE layout_locks (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,document_id uuid NOT NULL,owner_id uuid NOT NULL,token uuid NOT NULL,expires_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,project_id,document_id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,owner_id) REFERENCES users(organization_id,id)
);
ALTER TABLE layout_locks ENABLE ROW LEVEL SECURITY;ALTER TABLE layout_locks FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON layout_locks TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON layout_locks TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE,DELETE ON layout_locks TO vega_app;
