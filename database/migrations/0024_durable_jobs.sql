CREATE TABLE jobs (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,created_by uuid NOT NULL,
 operation_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),kind text NOT NULL CHECK(kind='safe.checksum'),schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version=1),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','policy_check','running','waiting_external','validating','completed','waiting_user','retry_wait','cancel_requested','cancelled','failed','reconciliation_required')),
 input jsonb NOT NULL,input_hash text NOT NULL,version integer NOT NULL DEFAULT 1,lease_owner uuid,lease_until timestamptz,fencing_token bigint NOT NULL DEFAULT 0,
 attempt integer NOT NULL DEFAULT 0,max_attempts integer NOT NULL DEFAULT 3 CHECK(max_attempts BETWEEN 1 AND 10),next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 result jsonb,error_class text,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE INDEX jobs_claim ON jobs(organization_id,next_attempt_at,created_at) WHERE state IN ('queued','retry_wait','running','waiting_external','cancel_requested');
CREATE TABLE job_steps (organization_id uuid NOT NULL,job_id uuid NOT NULL,step integer NOT NULL CHECK(step>=0),input_hash text NOT NULL,output_hash text NOT NULL,checkpoint jsonb NOT NULL,fencing_token bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(organization_id,job_id,step),FOREIGN KEY(organization_id,job_id) REFERENCES jobs(organization_id,id));
CREATE TABLE job_attempts (organization_id uuid NOT NULL,job_id uuid NOT NULL,attempt integer NOT NULL,worker_id uuid NOT NULL,fencing_token bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(organization_id,job_id,attempt),FOREIGN KEY(organization_id,job_id) REFERENCES jobs(organization_id,id));
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['jobs','job_steps','job_attempts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
GRANT UPDATE(state,version,lease_owner,lease_until,fencing_token,attempt,next_attempt_at,result,error_class,updated_at) ON jobs TO vega_app;
CREATE TRIGGER immutable_job_step BEFORE UPDATE OR DELETE ON job_steps FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
CREATE TRIGGER immutable_job_attempt BEFORE UPDATE OR DELETE ON job_attempts FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
