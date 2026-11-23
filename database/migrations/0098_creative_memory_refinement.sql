-- Server-owned context snapshots and resumable refinement proposals.
ALTER TABLE creative_requests ADD COLUMN generation_input jsonb;
ALTER TABLE creative_requests ADD COLUMN operation jsonb;
CREATE TABLE creative_series (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
CREATE TABLE creative_memory (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), status text NOT NULL CHECK(status IN ('proposed','active','rejected','disabled')),
 payload jsonb NOT NULL, created_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE creative_memory_history (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, memory_id uuid NOT NULL, version integer NOT NULL,
 status text NOT NULL, payload jsonb NOT NULL, actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(memory_id,version),
 FOREIGN KEY(organization_id,project_id,memory_id) REFERENCES creative_memory(organization_id,project_id,id)
);
CREATE TABLE creative_refinements (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 request_id uuid NOT NULL, work_id uuid NOT NULL, branch_id uuid NOT NULL, base_revision uuid NOT NULL,
 feedback text NOT NULL, before_text text NOT NULL, after_text text NOT NULL,
 state text NOT NULL DEFAULT 'proposed' CHECK(state IN ('proposed','accepted','rejected')),
 result_revision uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id,id) REFERENCES creative_requests(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,request_id) REFERENCES creative_requests(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,base_revision) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
CREATE INDEX creative_memory_project ON creative_memory(organization_id,project_id,status);
CREATE INDEX creative_refinement_work ON creative_refinements(organization_id,project_id,work_id,created_at);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['creative_series','creative_memory','creative_memory_history','creative_refinements'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',t);
  EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',t);
 END LOOP;
END $$;
GRANT UPDATE(version,status,payload,updated_at) ON creative_memory TO vega_app;
GRANT UPDATE(state,result_revision) ON creative_refinements TO vega_app;
