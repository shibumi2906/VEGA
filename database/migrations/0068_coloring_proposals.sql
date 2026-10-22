ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate','studio.export','coloring.generate'));
CREATE TABLE coloring_proposals (
 job_id uuid PRIMARY KEY REFERENCES jobs(id),organization_id uuid NOT NULL,project_id uuid NOT NULL,request jsonb NOT NULL,reservation_id uuid NOT NULL,
 result_id uuid,decision text NOT NULL DEFAULT 'proposed' CHECK(decision IN ('proposed','accepted','rejected')),review text,
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,project_id,result_id) REFERENCES coloring_documents(organization_id,project_id,id)
);
ALTER TABLE coloring_proposals ENABLE ROW LEVEL SECURITY;ALTER TABLE coloring_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON coloring_proposals TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON coloring_proposals TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON coloring_proposals TO vega_app;GRANT UPDATE(result_id,decision,review) ON coloring_proposals TO vega_app;
