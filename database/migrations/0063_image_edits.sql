CREATE TABLE image_edits (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,request_key uuid NOT NULL,request_hash text NOT NULL,
 source_version_id uuid NOT NULL,result_version_id uuid NOT NULL,spec jsonb NOT NULL,result jsonb NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,request_key),
 FOREIGN KEY(organization_id,project_id,source_version_id) REFERENCES asset_versions(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,result_version_id) REFERENCES asset_versions(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
ALTER TABLE image_edits ENABLE ROW LEVEL SECURITY;ALTER TABLE image_edits FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON image_edits TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON image_edits TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON image_edits TO vega_app;
CREATE TRIGGER immutable_image_edit BEFORE UPDATE OR DELETE ON image_edits FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
