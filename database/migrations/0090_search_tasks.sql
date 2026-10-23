ALTER TABLE editorial_tasks ADD COLUMN source_revision_id uuid;
ALTER TABLE editorial_tasks ADD COLUMN source_node_id uuid;
ALTER TABLE editorial_tasks ADD CONSTRAINT task_revision_source FOREIGN KEY(organization_id,project_id,work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id);
ALTER TABLE editorial_tasks DROP CONSTRAINT editorial_tasks_check;
ALTER TABLE editorial_tasks ADD CHECK (
 (source_revision_id IS NOT NULL AND source_node_id IS NOT NULL AND work_id IS NOT NULL AND thread_id IS NULL AND check_id IS NULL AND impact_report_id IS NULL AND issue_index IS NULL) OR
 (source_revision_id IS NULL AND source_node_id IS NULL AND (
 (impact_report_id IS NOT NULL AND work_id IS NOT NULL AND thread_id IS NULL AND check_id IS NULL AND issue_index IS NULL) OR
 (impact_report_id IS NULL AND ((thread_id IS NOT NULL AND work_id IS NOT NULL AND check_id IS NULL AND issue_index IS NULL) OR (thread_id IS NULL AND check_id IS NOT NULL AND issue_index IS NOT NULL))))));
