CREATE TABLE asset_uploads (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,actor_id uuid NOT NULL,
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 200),mime text NOT NULL CHECK(mime IN ('text/plain','image/png','application/zip')),
 expected_hash text NOT NULL CHECK(expected_hash~'^[a-f0-9]{64}$'),size integer NOT NULL CHECK(size BETWEEN 1 AND 16777216),
 state text NOT NULL DEFAULT 'staging' CHECK(state IN ('staging','uploaded','quarantined','clean','rejected','failed')),
 object_key text NOT NULL UNIQUE,final_key text UNIQUE,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE asset_uploads ENABLE ROW LEVEL SECURITY;ALTER TABLE asset_uploads FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON asset_uploads TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON asset_uploads TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON asset_uploads TO vega_app;GRANT UPDATE(state,final_key) ON asset_uploads TO vega_app;
CREATE FUNCTION guard_upload_transition() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.final_key IS NOT NULL AND NEW.final_key IS DISTINCT FROM OLD.final_key THEN RAISE EXCEPTION 'Immutable blob key' USING ERRCODE='23514'; END IF;
 IF OLD.state IN ('clean','rejected','failed') AND NEW.state<>OLD.state THEN RAISE EXCEPTION 'Terminal blob state' USING ERRCODE='23514'; END IF;
 RETURN NEW;END $$;
CREATE TRIGGER upload_transition BEFORE UPDATE ON asset_uploads FOR EACH ROW EXECUTE FUNCTION guard_upload_transition();
