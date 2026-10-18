ALTER TABLE projects DROP CONSTRAINT projects_status_check;
ALTER TABLE projects ADD CONSTRAINT projects_status_check CHECK(status IN ('active','archived','deleting'));
ALTER TABLE projects ADD COLUMN previous_status text;
ALTER TABLE projects ADD CONSTRAINT projects_previous_status_check CHECK(
 (status='deleting' AND previous_status IS NOT NULL AND previous_status IN ('active','archived')) OR
 (status<>'deleting' AND previous_status IS NULL)
);
CREATE FUNCTION check_project_transition() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status=NEW.status THEN RETURN NEW; END IF;
 IF OLD.status='deleting' AND NEW.status IS DISTINCT FROM OLD.previous_status THEN RAISE EXCEPTION 'Invalid project transition' USING ERRCODE='23514'; END IF;
 IF NEW.status='deleting' AND NEW.previous_status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'Invalid project transition' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER project_transition BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION check_project_transition();
-- Structure metadata has no asset/license/credential/content-byte columns.
CREATE TABLE project_structure_nodes (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 parent_id uuid, kind text NOT NULL CHECK(kind IN ('folder','studio')),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
 position integer NOT NULL CHECK(position>=0),
 UNIQUE(organization_id,project_id,id), CHECK(parent_id IS DISTINCT FROM id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,project_id,parent_id) REFERENCES project_structure_nodes(organization_id,project_id,id)
);
GRANT SELECT,INSERT ON project_structure_nodes TO vega_app;
ALTER TABLE project_structure_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_structure_nodes FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON project_structure_nodes TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON project_structure_nodes TO vega_migrator USING(true) WITH CHECK(true);
