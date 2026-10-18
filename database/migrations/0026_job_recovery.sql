CREATE TABLE provider_requests (id uuid PRIMARY KEY,organization_id uuid NOT NULL,job_id uuid NOT NULL,step integer NOT NULL,status text NOT NULL CHECK(status IN ('prepared','sent','received','unknown','reconciled')),external_id text,response jsonb,simulator boolean NOT NULL DEFAULT true,UNIQUE(organization_id,job_id,step),UNIQUE(organization_id,id),FOREIGN KEY(organization_id,job_id) REFERENCES jobs(organization_id,id));
CREATE TABLE provider_simulator_effects (request_id uuid PRIMARY KEY,organization_id uuid NOT NULL,external_id text NOT NULL,output_hash text NOT NULL,FOREIGN KEY(organization_id,request_id) REFERENCES provider_requests(organization_id,id));
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['provider_requests','provider_simulator_effects'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
GRANT UPDATE(status,external_id,response) ON provider_requests TO vega_app;
CREATE FUNCTION job_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.state=NEW.state THEN RETURN NEW; END IF;
 IF (OLD.state IN ('completed','cancelled') OR (OLD.state='reconciliation_required' AND NEW.state NOT IN ('waiting_user','cancel_requested','cancelled')) OR (OLD.state='failed' AND NEW.state<>'queued')) THEN RAISE EXCEPTION 'Terminal job transition' USING ERRCODE='23514';END IF;
 RETURN NEW;END $$;
CREATE TRIGGER job_state_transition BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION job_state_guard();
