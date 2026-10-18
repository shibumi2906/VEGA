CREATE TABLE revision_authors(organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,revision_id uuid PRIMARY KEY,actor_id uuid NOT NULL,
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id));
ALTER TABLE revision_authors ENABLE ROW LEVEL SECURITY;ALTER TABLE revision_authors FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON revision_authors TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON revision_authors TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON revision_authors TO vega_app;
CREATE TRIGGER immutable_revision_author BEFORE UPDATE OR DELETE ON revision_authors FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
CREATE FUNCTION record_revision_author() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE actor uuid:=nullif(current_setting('vega.actor_id',true),'')::uuid; BEGIN
 IF actor IS NOT NULL THEN INSERT INTO revision_authors VALUES(NEW.organization_id,NEW.project_id,NEW.work_id,NEW.id,actor);END IF;RETURN NEW;END $$;
CREATE TRIGGER record_revision_author AFTER INSERT ON work_revisions FOR EACH ROW EXECUTE FUNCTION record_revision_author();
