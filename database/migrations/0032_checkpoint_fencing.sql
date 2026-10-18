CREATE FUNCTION guard_job_checkpoint() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE job public.jobs%ROWTYPE;
BEGIN SELECT * INTO job FROM public.jobs WHERE organization_id=NEW.organization_id AND id=NEW.job_id FOR UPDATE;
 IF job.id IS NULL OR job.state<>'running' OR job.fencing_token<>NEW.fencing_token OR job.lease_until IS NULL OR job.lease_until<=clock_timestamp() THEN RAISE EXCEPTION 'STALE_JOB_FENCE' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER job_checkpoint_fence BEFORE INSERT ON job_steps FOR EACH ROW EXECUTE FUNCTION guard_job_checkpoint();
