CREATE TABLE search_documents (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, work_id uuid NOT NULL, branch_id uuid NOT NULL, revision_id uuid NOT NULL, node_id uuid NOT NULL,
 source_hash text NOT NULL, content text NOT NULL, normalized text NOT NULL, fts tsvector NOT NULL,
 kind text NOT NULL, locale text NOT NULL, state text NOT NULL, author_id uuid, source_created_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,project_id,revision_id,node_id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
CREATE INDEX search_documents_fts ON search_documents USING gin(fts);
CREATE INDEX search_documents_normalized ON search_documents(organization_id,project_id);
CREATE TABLE search_pending (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, event_id uuid PRIMARY KEY REFERENCES outbox_events(id)
);
CREATE FUNCTION enqueue_search_projection() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.type='works.revision.created' THEN
  INSERT INTO search_pending(organization_id,project_id,event_id)
  SELECT NEW.organization_id,project_id,NEW.id FROM work_revisions WHERE id=NEW.aggregate_id AND organization_id=NEW.organization_id ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER search_projection_event AFTER INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION enqueue_search_projection();
CREATE TABLE search_models (
 organization_id uuid NOT NULL, actor_id uuid NOT NULL, model_hash text NOT NULL, provider text NOT NULL, corpus_hash text NOT NULL, embeddings jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(organization_id,actor_id,model_hash)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['search_documents','search_pending','search_models'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',t);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO vega_app',t);
END LOOP;END $$;
