CREATE TABLE storyboard_documents (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,document_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),
 document jsonb NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,document_id,version),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
ALTER TABLE storyboard_documents ENABLE ROW LEVEL SECURITY;ALTER TABLE storyboard_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON storyboard_documents TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON storyboard_documents TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON storyboard_documents TO vega_app;
CREATE TRIGGER immutable_storyboard_document BEFORE UPDATE OR DELETE ON storyboard_documents FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
