CREATE TABLE visual_bibles (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,bible_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),
 document jsonb NOT NULL,canonical_hash text NOT NULL,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),UNIQUE(organization_id,project_id,bible_id,version),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE visual_bible_approvals (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,bible_version_id uuid PRIMARY KEY,actor_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(organization_id,project_id,bible_version_id) REFERENCES visual_bibles(organization_id,project_id,id),FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['visual_bibles','visual_bible_approvals'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
 EXECUTE format('CREATE TRIGGER immutable_%I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab,tab);
END LOOP;END $$;
