-- Disposable benchmark schema in vega_test only. Not a production migration.
CREATE SCHEMA vega_tree_probe;
CREATE TABLE vega_tree_probe.nodes (
  project_id integer NOT NULL,
  id bigint NOT NULL,
  parent_id bigint,
  title text NOT NULL,
  PRIMARY KEY(project_id, id),
  FOREIGN KEY(project_id, parent_id) REFERENCES vega_tree_probe.nodes(project_id, id),
  CHECK(parent_id IS DISTINCT FROM id)
);
CREATE INDEX nodes_children ON vega_tree_probe.nodes(project_id, parent_id, id);
CREATE FUNCTION vega_tree_probe.guard_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(78341, NEW.project_id);
  IF NEW.parent_id IS NOT NULL AND EXISTS (
    WITH RECURSIVE ancestors AS (
      SELECT id,parent_id FROM vega_tree_probe.nodes WHERE project_id=NEW.project_id AND id=NEW.parent_id
      UNION ALL
      SELECT n.id,n.parent_id FROM vega_tree_probe.nodes n JOIN ancestors a ON n.id=a.parent_id WHERE n.project_id=NEW.project_id
    ) SELECT 1 FROM ancestors WHERE id=NEW.id
  ) THEN RAISE EXCEPTION 'TREE_CYCLE' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
-- Bulk initial load is a valid generated tree; production insertion will use a project command lock.
CREATE TRIGGER guard_move BEFORE UPDATE OF parent_id ON vega_tree_probe.nodes
FOR EACH ROW EXECUTE FUNCTION vega_tree_probe.guard_move();
CREATE TABLE vega_tree_probe.edges (
  project_id integer NOT NULL,
  source_id bigint NOT NULL,
  target_id bigint NOT NULL,
  PRIMARY KEY(project_id,source_id,target_id),
  FOREIGN KEY(project_id,source_id) REFERENCES vega_tree_probe.nodes(project_id,id),
  FOREIGN KEY(project_id,target_id) REFERENCES vega_tree_probe.nodes(project_id,id),
  CHECK(source_id<>target_id)
);
CREATE FUNCTION vega_tree_probe.guard_edge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(78341, NEW.project_id);
  IF EXISTS (
    WITH RECURSIVE reachable(id) AS (
      SELECT NEW.target_id
      UNION
      SELECT e.target_id FROM vega_tree_probe.edges e JOIN reachable r ON r.id=e.source_id WHERE e.project_id=NEW.project_id
    ) SELECT 1 FROM reachable WHERE id=NEW.source_id
  ) THEN RAISE EXCEPTION 'DAG_CYCLE' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_edge BEFORE INSERT OR UPDATE ON vega_tree_probe.edges
FOR EACH ROW EXECUTE FUNCTION vega_tree_probe.guard_edge();
