CREATE TABLE merge_provenance (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,revision_id uuid PRIMARY KEY,
 base_revision_id uuid NOT NULL,target_revision_id uuid NOT NULL,source_revision_id uuid NOT NULL,
 actor_id uuid NOT NULL,choices jsonb NOT NULL,preview_hash text NOT NULL CHECK(length(preview_hash)=64),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,base_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,target_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
ALTER TABLE merge_provenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE merge_provenance FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON merge_provenance TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON merge_provenance TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON merge_provenance TO vega_app;
CREATE TRIGGER immutable_merge_provenance BEFORE UPDATE OR DELETE ON merge_provenance FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
