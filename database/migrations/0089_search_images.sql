CREATE TABLE search_image_features (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,asset_version_id uuid NOT NULL,source_hash text NOT NULL,method text NOT NULL,fingerprint text NOT NULL,
 PRIMARY KEY(organization_id,project_id,asset_version_id),FOREIGN KEY(organization_id,project_id,asset_version_id) REFERENCES asset_versions(organization_id,project_id,id)
);
ALTER TABLE search_image_features ENABLE ROW LEVEL SECURITY;ALTER TABLE search_image_features FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON search_image_features TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON search_image_features TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE,DELETE ON search_image_features TO vega_app;
