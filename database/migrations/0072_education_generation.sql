ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate','studio.export','coloring.generate','education.learner.generate','education.key.generate'));
CREATE TABLE education_generation (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,audience text NOT NULL CHECK(audience IN ('learner','teacher')),
 request jsonb NOT NULL,reservation_id uuid NOT NULL,result_id uuid,issues jsonb NOT NULL DEFAULT '[]',
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
ALTER TABLE education_generation ENABLE ROW LEVEL SECURITY;ALTER TABLE education_generation FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON education_generation TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON education_generation TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON education_generation TO vega_app;GRANT UPDATE(result_id,issues) ON education_generation TO vega_app;
