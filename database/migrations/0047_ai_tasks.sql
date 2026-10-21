CREATE TABLE ai_settings (
 organization_id uuid PRIMARY KEY REFERENCES organizations(id),version integer NOT NULL DEFAULT 1,
 policy jsonb NOT NULL
);
CREATE TABLE ai_tasks (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,
 reservation_id uuid NOT NULL,request jsonb NOT NULL,
 result_nodes jsonb,decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','rejected')),
 accepted_revision_id uuid,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(organization_id,project_id,reservation_id) REFERENCES ai_reservations(organization_id,project_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['ai_settings','ai_tasks'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
GRANT UPDATE(version,policy) ON ai_settings TO vega_app;
GRANT UPDATE(result_nodes,decision,accepted_revision_id) ON ai_tasks TO vega_app;
CREATE FUNCTION guard_ai_proposal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.decision<>'pending' OR (OLD.result_nodes IS NOT NULL AND NEW.result_nodes IS DISTINCT FROM OLD.result_nodes) THEN RAISE EXCEPTION 'AI proposal immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ai_proposal_immutable BEFORE UPDATE ON ai_tasks FOR EACH ROW EXECUTE FUNCTION guard_ai_proposal();
