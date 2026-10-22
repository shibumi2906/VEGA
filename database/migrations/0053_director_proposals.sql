ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate'));
CREATE TABLE director_proposals (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,
 work_id uuid NOT NULL,branch_id uuid NOT NULL,source_revision_id uuid NOT NULL,
 request jsonb NOT NULL,result jsonb,decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','rejected')),
 accepted_id uuid REFERENCES director_documents(id),
 FOREIGN KEY(organization_id,project_id,work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id)
);
CREATE TABLE generation_batch_children (
 batch_id uuid PRIMARY KEY REFERENCES generation_batches(id),organization_id uuid NOT NULL,
 project_id uuid NOT NULL,job_id uuid NOT NULL UNIQUE REFERENCES director_proposals(job_id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['director_proposals','generation_batch_children'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
GRANT UPDATE(result,decision,accepted_id) ON director_proposals TO vega_app;
CREATE FUNCTION guard_director_proposal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.decision<>'pending' OR (OLD.result IS NOT NULL AND NEW.result IS DISTINCT FROM OLD.result) THEN RAISE EXCEPTION 'Director proposal immutable' USING ERRCODE='23514';END IF;RETURN NEW;END $$;
CREATE TRIGGER immutable_director_proposal BEFORE UPDATE ON director_proposals FOR EACH ROW EXECUTE FUNCTION guard_director_proposal();
CREATE TRIGGER immutable_batch_child BEFORE UPDATE OR DELETE ON generation_batch_children FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
