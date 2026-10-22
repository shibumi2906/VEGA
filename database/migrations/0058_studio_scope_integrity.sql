-- New batches allocate the dependent job ID before the screenplay completes.
-- Existing batches retain their existing child IDs; no user data is rewritten.
ALTER TABLE generation_batches ADD COLUMN director_job_id uuid;
ALTER TABLE generation_batches ALTER COLUMN director_job_id SET DEFAULT gen_random_uuid();
ALTER TABLE generation_batches ADD UNIQUE(director_job_id);
ALTER TABLE generation_batches ADD UNIQUE(organization_id,project_id,id);
ALTER TABLE generation_batches ADD FOREIGN KEY(organization_id,project_id,screenplay_job_id) REFERENCES jobs(organization_id,project_id,id);
ALTER TABLE generation_batches ADD FOREIGN KEY(organization_id,project_id,quote_id) REFERENCES ai_quotes(organization_id,project_id,id);
ALTER TABLE director_documents ADD UNIQUE(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE work_revisions ADD UNIQUE(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_documents ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_heads ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,document_id) REFERENCES director_documents(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_heads ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,approved_id) REFERENCES director_documents(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_proposals ADD UNIQUE(organization_id,project_id,job_id);
ALTER TABLE director_proposals ADD FOREIGN KEY(organization_id,project_id,job_id) REFERENCES jobs(organization_id,project_id,id);
ALTER TABLE director_proposals ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_proposals ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,accepted_id) REFERENCES director_documents(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE director_proposals ADD CHECK(
 (request#>>'{scope,organizationId}')::uuid IS NOT DISTINCT FROM organization_id AND
 (request#>>'{scope,projectId}')::uuid IS NOT DISTINCT FROM project_id AND
 (request#>>'{scope,workId}')::uuid IS NOT DISTINCT FROM work_id AND
 (request#>>'{scope,branchId}')::uuid IS NOT DISTINCT FROM branch_id AND
 (request->>'revisionId')::uuid IS NOT DISTINCT FROM source_revision_id
);
ALTER TABLE generation_batch_children ADD FOREIGN KEY(organization_id,project_id,batch_id) REFERENCES generation_batches(organization_id,project_id,id);
ALTER TABLE generation_batch_children ADD FOREIGN KEY(organization_id,project_id,job_id) REFERENCES director_proposals(organization_id,project_id,job_id);
ALTER TABLE director_exports ADD FOREIGN KEY(organization_id,project_id,job_id) REFERENCES jobs(organization_id,project_id,id);
ALTER TABLE director_exports ADD FOREIGN KEY(organization_id,project_id,work_id,branch_id,document_id) REFERENCES director_documents(organization_id,project_id,work_id,branch_id,id);
ALTER TABLE adaptation_profiles ADD UNIQUE(organization_id,project_id,adaptation_id,id);
ALTER TABLE adaptation_mappings ADD FOREIGN KEY(organization_id,project_id,adaptation_id,profile_id) REFERENCES adaptation_profiles(organization_id,project_id,adaptation_id,id);
