CREATE TABLE screenplay_production(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,revision_id uuid NOT NULL,
 baseline jsonb NOT NULL CHECK(baseline->>'schemaVersion'='1' AND octet_length(baseline::text)<=2097152),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 100),revision_date date NOT NULL,color text NOT NULL CHECK(color IN ('white','blue','pink','yellow','green')),
 author_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),FOREIGN KEY(organization_id,author_id) REFERENCES users(organization_id,id)
);
ALTER TABLE screenplay_production ENABLE ROW LEVEL SECURITY;ALTER TABLE screenplay_production FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON screenplay_production TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON screenplay_production TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON screenplay_production TO vega_app;
CREATE TRIGGER immutable_production BEFORE UPDATE OR DELETE ON screenplay_production FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
