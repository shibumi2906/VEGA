ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate'));
CREATE TABLE visual_proposals (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,request_key uuid NOT NULL,
 request_hash text NOT NULL,request jsonb NOT NULL,reservation_id uuid NOT NULL,result_version_id uuid,edit_id uuid,
 decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','rejected')),review jsonb,
 UNIQUE(organization_id,project_id,request_key),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,project_id,result_version_id) REFERENCES asset_versions(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,edit_id) REFERENCES image_edits(organization_id,project_id,id),
 FOREIGN KEY(reservation_id) REFERENCES ai_reservations(id)
);
ALTER TABLE visual_proposals ENABLE ROW LEVEL SECURITY;ALTER TABLE visual_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON visual_proposals TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON visual_proposals TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON visual_proposals TO vega_app;
GRANT UPDATE(result_version_id,edit_id,decision,review) ON visual_proposals TO vega_app;
CREATE FUNCTION guard_visual_proposal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.decision<>'pending' OR (OLD.result_version_id IS NOT NULL AND (NEW.result_version_id IS DISTINCT FROM OLD.result_version_id OR NEW.edit_id IS DISTINCT FROM OLD.edit_id)) THEN RAISE EXCEPTION 'Visual proposal immutable';END IF;RETURN NEW;
END $$;
CREATE TRIGGER immutable_visual_proposal BEFORE UPDATE ON visual_proposals FOR EACH ROW EXECUTE FUNCTION guard_visual_proposal();
