CREATE TABLE localization_sources (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,node_id uuid NOT NULL,revision_id uuid NOT NULL,
 segment_id uuid NOT NULL,locale text NOT NULL,source_hash text NOT NULL CHECK(length(source_hash)=64),text text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,work_id,branch_id,node_id,revision_id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,branch_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id,node_id) REFERENCES node_versions(organization_id,project_id,work_id,revision_id,node_id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE localization_targets (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,source_id uuid NOT NULL,locale text NOT NULL,version integer NOT NULL CHECK(version>0),text text NOT NULL,
 state text NOT NULL CHECK(state IN ('machine','review')),issues jsonb NOT NULL DEFAULT '[]',created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,source_id,locale,version),
 FOREIGN KEY(organization_id,project_id,source_id) REFERENCES localization_sources(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE localization_approvals (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,target_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('text','layout')),canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,project_id,target_id,kind),
 FOREIGN KEY(organization_id,project_id,target_id) REFERENCES localization_targets(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE localization_glossaries (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),locale text NOT NULL,terms jsonb NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,locale,version),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['localization_sources','localization_targets','localization_approvals','localization_glossaries'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
 EXECUTE format('CREATE TRIGGER immutable_localization BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab);
END LOOP;END $$;
