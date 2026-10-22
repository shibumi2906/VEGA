CREATE TABLE narrative_graphs (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,document_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),document jsonb NOT NULL,canonical_hash text NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,document_id,version),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE narrative_nodes (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,graph_revision_id uuid NOT NULL,node_id uuid NOT NULL,document jsonb NOT NULL,
 PRIMARY KEY(organization_id,project_id,graph_revision_id,node_id),
 FOREIGN KEY(organization_id,project_id,graph_revision_id) REFERENCES narrative_graphs(organization_id,project_id,id)
);
CREATE TABLE narrative_edges (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,graph_revision_id uuid NOT NULL,edge_id uuid NOT NULL,from_node uuid NOT NULL,to_node uuid NOT NULL,document jsonb NOT NULL,
 PRIMARY KEY(organization_id,project_id,graph_revision_id,edge_id),
 FOREIGN KEY(organization_id,project_id,graph_revision_id,from_node) REFERENCES narrative_nodes(organization_id,project_id,graph_revision_id,node_id),
 FOREIGN KEY(organization_id,project_id,graph_revision_id,to_node) REFERENCES narrative_nodes(organization_id,project_id,graph_revision_id,node_id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['narrative_graphs','narrative_nodes','narrative_edges'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
 EXECUTE format('CREATE TRIGGER immutable_version BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab);
END LOOP;END $$;
