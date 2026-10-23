ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate','studio.export','coloring.generate','education.learner.generate','education.key.generate','localization.translate','release.build','distribution.send'));
CREATE TABLE distribution_operations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,release_id uuid NOT NULL,job_id uuid NOT NULL REFERENCES jobs(id),
 request_hash text NOT NULL,metadata jsonb NOT NULL,scenario text NOT NULL,state text NOT NULL CHECK(state IN ('queued','sending','unknown','published','not_found','recalled','failed')),
 external_id text,attempts integer NOT NULL DEFAULT 0,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),FOREIGN KEY(organization_id,project_id,release_id) REFERENCES releases(organization_id,project_id,id)
);
CREATE TABLE channel_simulator_effects (
 operation_id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,external_id uuid NOT NULL,request_hash text NOT NULL,
 state text NOT NULL CHECK(state IN ('published','recalled')),artifact_hash text NOT NULL,
 FOREIGN KEY(organization_id,project_id,operation_id) REFERENCES distribution_operations(organization_id,project_id,id)
);
CREATE TABLE distribution_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,operation_id uuid NOT NULL,
 action text NOT NULL,outcome text NOT NULL,detail jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id,operation_id) REFERENCES distribution_operations(organization_id,project_id,id)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['distribution_operations','channel_simulator_effects','distribution_history'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',t);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',t);
END LOOP;END $$;
GRANT UPDATE(state,external_id,attempts,job_id) ON distribution_operations TO vega_app;
GRANT UPDATE(state) ON channel_simulator_effects TO vega_app;
GRANT USAGE,SELECT ON SEQUENCE distribution_history_id_seq TO vega_app;
CREATE TRIGGER immutable_distribution_history BEFORE UPDATE OR DELETE ON distribution_history FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
