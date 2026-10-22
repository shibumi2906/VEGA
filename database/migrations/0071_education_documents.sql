CREATE TABLE education_documents (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,document_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),
 document jsonb NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,document_id,version),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE education_keys (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,learner_revision_id uuid NOT NULL,document jsonb NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),FOREIGN KEY(organization_id,project_id,learner_revision_id) REFERENCES education_documents(organization_id,project_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE education_approvals (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,learner_revision_id uuid NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,project_id,learner_revision_id),FOREIGN KEY(organization_id,project_id,learner_revision_id) REFERENCES education_documents(organization_id,project_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['education_documents','education_keys','education_approvals'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
 EXECUTE format('CREATE TRIGGER immutable_%I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab,tab);
END LOOP;END $$;
