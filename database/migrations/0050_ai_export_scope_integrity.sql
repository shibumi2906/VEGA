ALTER TABLE screenplay_exports ADD CONSTRAINT export_job_scope_fk
 FOREIGN KEY(organization_id,project_id,job_id) REFERENCES jobs(organization_id,project_id,id);
ALTER TABLE ai_tasks ADD CONSTRAINT ai_job_scope_fk
 FOREIGN KEY(organization_id,project_id,job_id) REFERENCES jobs(organization_id,project_id,id);
ALTER TABLE ai_tasks ADD COLUMN work_id uuid GENERATED ALWAYS AS ((request#>>'{scope,workId}')::uuid) STORED;
ALTER TABLE ai_tasks ADD COLUMN branch_id uuid GENERATED ALWAYS AS ((request#>>'{scope,branchId}')::uuid) STORED;
ALTER TABLE ai_tasks ADD COLUMN source_revision_id uuid GENERATED ALWAYS AS ((request->>'revisionId')::uuid) STORED;
ALTER TABLE ai_tasks ADD CONSTRAINT ai_request_scope_check CHECK(
 (request#>>'{scope,organizationId}')::uuid IS NOT DISTINCT FROM organization_id AND
 (request#>>'{scope,projectId}')::uuid IS NOT DISTINCT FROM project_id AND
 work_id IS NOT NULL AND branch_id IS NOT NULL AND source_revision_id IS NOT NULL
);
ALTER TABLE ai_tasks ADD CONSTRAINT ai_branch_scope_fk
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id);
ALTER TABLE ai_tasks ADD CONSTRAINT ai_source_scope_fk
 FOREIGN KEY(organization_id,project_id,work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id);
ALTER TABLE ai_tasks ADD CONSTRAINT ai_accept_scope_fk
 FOREIGN KEY(organization_id,project_id,work_id,accepted_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id);
