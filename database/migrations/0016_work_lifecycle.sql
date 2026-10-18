ALTER TABLE works ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE works ADD COLUMN approved_revision_id uuid;
ALTER TABLE works ADD COLUMN approved_hash text;
ALTER TABLE works ADD CONSTRAINT approved_revision_fk FOREIGN KEY(organization_id,project_id,id,approved_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id);
ALTER TABLE works ADD CONSTRAINT approval_pair CHECK((approved_revision_id IS NULL)=(approved_hash IS NULL));
GRANT UPDATE(version,approved_revision_id,approved_hash) ON works TO vega_app;
CREATE TABLE work_decisions (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,
 version integer NOT NULL,from_state text NOT NULL,to_state text NOT NULL,
 revision_id uuid NOT NULL,revision_hash text NOT NULL,actor_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,project_id,work_id,version),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE work_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON work_decisions TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON work_decisions TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON work_decisions TO vega_app;
CREATE TRIGGER immutable_decision BEFORE UPDATE OR DELETE ON work_decisions FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
