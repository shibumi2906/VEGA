CREATE TABLE narrative_approvals (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,graph_revision_id uuid NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,project_id,graph_revision_id),
 FOREIGN KEY(organization_id,project_id,graph_revision_id) REFERENCES narrative_graphs(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE narrative_proposals (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,source_id uuid NOT NULL,source_hash text NOT NULL,
 quote_id uuid NOT NULL UNIQUE,reservation_id uuid NOT NULL,request jsonb NOT NULL,result jsonb NOT NULL,
 decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','accepted','rejected')),accepted_id uuid,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id,source_id) REFERENCES narrative_graphs(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,accepted_id) REFERENCES narrative_graphs(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,quote_id) REFERENCES ai_quotes(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,reservation_id) REFERENCES ai_reservations(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['narrative_approvals','narrative_proposals'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
CREATE TRIGGER immutable_narrative_approval BEFORE UPDATE OR DELETE ON narrative_approvals FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
GRANT UPDATE(decision,accepted_id) ON narrative_proposals TO vega_app;
CREATE TRIGGER immutable_narrative_proposal BEFORE UPDATE ON narrative_proposals FOR EACH ROW EXECUTE FUNCTION guard_director_proposal();
