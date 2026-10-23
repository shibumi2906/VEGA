ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK(kind IN ('safe.checksum','screenplay.export','ai.generate','director.generate','director.export','book.export','visual.generate','studio.export','coloring.generate','education.learner.generate','education.key.generate','localization.translate','release.build'));
CREATE TABLE release_preflights (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 layout_id uuid NOT NULL, profile_id uuid NOT NULL, manifest jsonb NOT NULL, manifest_hash text NOT NULL,
 issues jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,layout_id) REFERENCES layout_versions(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,profile_id) REFERENCES production_profile_versions(organization_id,project_id,id)
);
CREATE TABLE release_builds (
 job_id uuid PRIMARY KEY REFERENCES jobs(id), organization_id uuid NOT NULL, project_id uuid NOT NULL, preflight_id uuid NOT NULL,
 UNIQUE(organization_id,project_id,job_id), FOREIGN KEY(organization_id,project_id,preflight_id) REFERENCES release_preflights(organization_id,project_id,id)
);
CREATE TABLE release_artifacts (
 job_id uuid PRIMARY KEY REFERENCES release_builds(job_id), organization_id uuid NOT NULL, project_id uuid NOT NULL,
 bytes bytea NOT NULL CHECK(octet_length(bytes) BETWEEN 1 AND 16777216), artifact_hash text NOT NULL,
 proof jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,job_id), FOREIGN KEY(organization_id,project_id,job_id) REFERENCES release_builds(organization_id,project_id,job_id)
);
CREATE TABLE releases (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, candidate_id uuid NOT NULL,
 operation_id uuid NOT NULL, request_hash text NOT NULL, market text NOT NULL, manifest jsonb NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id), UNIQUE(organization_id,project_id,operation_id),
 FOREIGN KEY(organization_id,project_id,candidate_id) REFERENCES release_artifacts(organization_id,project_id,job_id)
);
CREATE TABLE release_revocations (
 release_id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, reason text NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,project_id,release_id) REFERENCES releases(organization_id,project_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['release_preflights','release_builds','release_artifacts','releases','release_revocations'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',t);
  EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',t);
  EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',t);
  EXECUTE format('CREATE TRIGGER immutable_release_row BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',t);
 END LOOP;
END $$;
