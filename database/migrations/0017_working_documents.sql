CREATE TABLE working_documents (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 epoch uuid NOT NULL,version integer NOT NULL DEFAULT 1 CHECK(version>0),nodes jsonb NOT NULL CHECK(jsonb_typeof(nodes)='array'),
 UNIQUE(organization_id,project_id,work_id,branch_id),UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id)
);
CREATE TABLE document_commands (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,document_id uuid NOT NULL,epoch uuid NOT NULL,version integer NOT NULL,
 command jsonb NOT NULL,actor_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,document_id,version),
 FOREIGN KEY(organization_id,document_id) REFERENCES working_documents(organization_id,id)
);
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['working_documents','document_commands'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE(epoch,version,nodes) ON working_documents TO vega_app;
CREATE TRIGGER immutable_command BEFORE UPDATE OR DELETE ON document_commands FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
