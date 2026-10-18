CREATE TABLE projects (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 rights_holder_kind text NOT NULL CHECK(rights_holder_kind IN ('person','organization')),
 rights_holder_name text NOT NULL CHECK(length(btrim(rights_holder_name)) BETWEEN 1 AND 300),
 status text NOT NULL DEFAULT 'active' CHECK(status='active'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 approver_membership_id uuid NOT NULL,
 approver_state text NOT NULL DEFAULT 'active' CHECK(approver_state='active'),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
CREATE TABLE project_memberships (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, user_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','revoked')),
 UNIQUE(organization_id,project_id,id,state), UNIQUE(organization_id,project_id,user_id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id)
);
ALTER TABLE projects ADD CONSTRAINT projects_approver_fk FOREIGN KEY(organization_id,id,approver_membership_id,approver_state)
 REFERENCES project_memberships(organization_id,project_id,id,state) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE project_approver_history (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 from_membership_id uuid, to_membership_id uuid NOT NULL,
 actor_id uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE access_grants ADD CONSTRAINT access_grants_project_fk FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id);
GRANT SELECT,INSERT,UPDATE ON projects,project_memberships TO vega_app;
GRANT SELECT,INSERT ON project_approver_history TO vega_app;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['projects','project_memberships','project_approver_history'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY company_scope ON public.%I TO vega_app,vega_worker USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
  EXECUTE format('CREATE POLICY maintenance ON public.%I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 END LOOP;
END $$;
