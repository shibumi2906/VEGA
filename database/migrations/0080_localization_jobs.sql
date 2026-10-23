CREATE TABLE localization_jobs (
 job_id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,source_id uuid NOT NULL,locale text NOT NULL,batch_key text NOT NULL,request_hash text NOT NULL,
 reservation_id uuid NOT NULL,request jsonb NOT NULL,target_id uuid,
 UNIQUE(organization_id,project_id,batch_key,locale),
 FOREIGN KEY(organization_id,project_id,job_id) REFERENCES jobs(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,source_id) REFERENCES localization_sources(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,target_id) REFERENCES localization_targets(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,reservation_id) REFERENCES ai_reservations(organization_id,project_id,id)
);
ALTER TABLE localization_jobs ENABLE ROW LEVEL SECURITY;ALTER TABLE localization_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON localization_jobs TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON localization_jobs TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE(target_id) ON localization_jobs TO vega_app;
CREATE FUNCTION guard_localization_job() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF (to_jsonb(NEW)-'target_id') IS DISTINCT FROM (to_jsonb(OLD)-'target_id') OR OLD.target_id IS NOT NULL THEN RAISE EXCEPTION 'immutable localization request/result';END IF;RETURN NEW;END $$;
CREATE TRIGGER immutable_localization_request BEFORE UPDATE ON localization_jobs FOR EACH ROW EXECUTE FUNCTION guard_localization_job();
