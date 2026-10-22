ALTER TABLE asset_uploads DROP CONSTRAINT asset_uploads_mime_check;
ALTER TABLE asset_uploads ADD CONSTRAINT asset_uploads_mime_check CHECK(mime IN ('text/plain','image/png','application/zip','video/mp4','audio/wav'));
CREATE TABLE media_sources (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,original_version_id uuid NOT NULL,
 original_hash text NOT NULL,proxy bytea NOT NULL CHECK(octet_length(proxy) BETWEEN 1 AND 16777216),proxy_hash text GENERATED ALWAYS AS(encode(sha256(proxy),'hex')) STORED,
 proxy_mime text NOT NULL,metadata jsonb NOT NULL,toolchain text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id),
 FOREIGN KEY(organization_id,project_id,original_version_id) REFERENCES asset_versions(organization_id,project_id,id)
);
ALTER TABLE media_sources ENABLE ROW LEVEL SECURITY;ALTER TABLE media_sources FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON media_sources TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON media_sources TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON media_sources TO vega_app;
CREATE TRIGGER immutable_media_source BEFORE UPDATE OR DELETE ON media_sources FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
