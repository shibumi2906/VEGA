CREATE TABLE director_documents (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 source_revision_id uuid NOT NULL,document jsonb NOT NULL,canonical_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 CHECK(document->>'revisionId'=id::text AND document->'source'->>'revisionId'=source_revision_id::text AND document->'source'->>'workId'=work_id::text AND document->'source'->>'projectId'=project_id::text AND document->'source'->>'organizationId'=organization_id::text AND document->'source'->>'branchId'=branch_id::text)
);
CREATE TABLE director_heads (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 document_id uuid NOT NULL,version integer NOT NULL DEFAULT 1,state text NOT NULL DEFAULT 'working' CHECK(state IN ('working','approved')),
 approved_id uuid,PRIMARY KEY(organization_id,project_id,work_id,branch_id),
 FOREIGN KEY(organization_id,project_id,work_id,document_id) REFERENCES director_documents(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,approved_id) REFERENCES director_documents(organization_id,project_id,work_id,id)
);
ALTER TABLE director_documents ENABLE ROW LEVEL SECURITY;ALTER TABLE director_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON director_documents TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON director_documents TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON director_documents TO vega_app;
CREATE TRIGGER immutable_director BEFORE UPDATE OR DELETE ON director_documents FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
ALTER TABLE director_heads ENABLE ROW LEVEL SECURITY;ALTER TABLE director_heads FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON director_heads TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON director_heads TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON director_heads TO vega_app;
