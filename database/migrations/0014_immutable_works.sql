CREATE TABLE works (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 300),
 state text NOT NULL DEFAULT 'working' CHECK(state IN ('working','editing','approved','release_preparation','released','archived')),
 UNIQUE(organization_id,project_id,id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
CREATE TABLE work_branches (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),head_revision_id uuid,
 UNIQUE(organization_id,project_id,work_id,id),UNIQUE(organization_id,project_id,work_id,name),
 FOREIGN KEY(organization_id,project_id,work_id) REFERENCES works(organization_id,project_id,id)
);
CREATE TABLE work_nodes (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('root','scene','shot','character','location','beat','comment')),
 UNIQUE(organization_id,project_id,work_id,id),UNIQUE(organization_id,project_id,work_id,id,kind),
 FOREIGN KEY(organization_id,project_id,work_id) REFERENCES works(organization_id,project_id,id)
);
CREATE TABLE work_revisions (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,
 schema_version integer NOT NULL CHECK(schema_version=1),manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object' AND jsonb_typeof(manifest->'nodes')='array' AND jsonb_typeof(manifest->'parents')='array'),
 canonical_bytes bytea NOT NULL CHECK(convert_from(canonical_bytes,'UTF8')::jsonb=manifest),
 canonical_hash text GENERATED ALWAYS AS (encode(sha256(canonical_bytes),'hex')) STORED,
 created_txid bigint NOT NULL DEFAULT txid_current(),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id)
);
ALTER TABLE work_branches ADD CONSTRAINT branch_head_fk FOREIGN KEY(organization_id,project_id,work_id,head_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id);
CREATE TABLE node_versions (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,revision_id uuid NOT NULL,node_id uuid NOT NULL,
 kind text NOT NULL,parent_node_id uuid,position integer NOT NULL CHECK(position>=0),
 schema_version integer NOT NULL CHECK(schema_version=1),data jsonb NOT NULL CHECK(jsonb_typeof(data)='object'),
 canonical_bytes bytea NOT NULL CHECK(convert_from(canonical_bytes,'UTF8')::jsonb=data),
 canonical_hash text GENERATED ALWAYS AS (encode(sha256(canonical_bytes),'hex')) STORED,
 PRIMARY KEY(organization_id,project_id,work_id,revision_id,node_id),CHECK(parent_node_id IS DISTINCT FROM node_id),CHECK((kind='root' AND parent_node_id IS NULL) OR (kind<>'root' AND parent_node_id IS NOT NULL)),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,node_id,kind) REFERENCES work_nodes(organization_id,project_id,work_id,id,kind),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id,parent_node_id) REFERENCES node_versions(organization_id,project_id,work_id,revision_id,node_id)
);
CREATE UNIQUE INDEX revision_one_root ON node_versions(organization_id,project_id,work_id,revision_id) WHERE kind='root';
CREATE TABLE text_versions (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,revision_id uuid NOT NULL,node_id uuid NOT NULL,
 schema_version integer NOT NULL CHECK(schema_version=1),content text NOT NULL,
 canonical_bytes bytea NOT NULL CHECK(convert_from(canonical_bytes,'UTF8')=content),
 canonical_hash text GENERATED ALWAYS AS (encode(sha256(canonical_bytes),'hex')) STORED,
 PRIMARY KEY(organization_id,project_id,work_id,revision_id,node_id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id,node_id) REFERENCES node_versions(organization_id,project_id,work_id,revision_id,node_id)
);
CREATE TABLE revision_parents (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,revision_id uuid NOT NULL,parent_revision_id uuid NOT NULL,
 parent_order integer NOT NULL CHECK(parent_order>=0),
 PRIMARY KEY(organization_id,project_id,work_id,revision_id,parent_revision_id),UNIQUE(organization_id,project_id,work_id,revision_id,parent_order),CHECK(revision_id<>parent_revision_id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,parent_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
ALTER TABLE access_grants ADD CONSTRAINT access_grants_work_fk FOREIGN KEY(organization_id,project_id,work_id) REFERENCES works(organization_id,project_id,id);
CREATE FUNCTION freeze_revision_txid() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN NEW.created_txid=txid_current(); RETURN NEW; END $$;
CREATE TRIGGER revision_txid BEFORE INSERT ON work_revisions FOR EACH ROW EXECUTE FUNCTION freeze_revision_txid();
CREATE FUNCTION reject_version_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'Immutable version' USING ERRCODE='23514'; END $$;
CREATE FUNCTION guard_snapshot_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE revision_txid bigint; parent_kind text;
BEGIN
 SELECT created_txid INTO revision_txid FROM public.work_revisions WHERE id=NEW.revision_id AND organization_id=NEW.organization_id AND project_id=NEW.project_id AND work_id=NEW.work_id;
 IF revision_txid IS DISTINCT FROM txid_current() THEN RAISE EXCEPTION 'Snapshot is frozen' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='node_versions' THEN
  IF NEW.kind='shot' THEN
   SELECT kind INTO parent_kind FROM public.node_versions WHERE organization_id=NEW.organization_id AND project_id=NEW.project_id AND work_id=NEW.work_id AND revision_id=NEW.revision_id AND node_id=NEW.parent_node_id;
   IF parent_kind IS DISTINCT FROM 'scene' THEN RAISE EXCEPTION 'Shot requires same-revision scene' USING ERRCODE='23514'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='revision_parents' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.work_id::text,3014));
  IF EXISTS(WITH RECURSIVE ancestors(id) AS (SELECT NEW.parent_revision_id UNION SELECT p.parent_revision_id FROM public.revision_parents p JOIN ancestors a ON p.revision_id=a.id WHERE p.work_id=NEW.work_id AND p.organization_id=NEW.organization_id) SELECT 1 FROM ancestors WHERE id=NEW.revision_id) THEN RAISE EXCEPTION 'Revision parent cycle' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['work_nodes','work_revisions','node_versions','text_versions','revision_parents'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_version BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab);
 END LOOP;
 FOREACH tab IN ARRAY ARRAY['node_versions','text_versions','revision_parents'] LOOP
  EXECUTE format('CREATE TRIGGER snapshot_creation_only BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION guard_snapshot_insert()',tab);
 END LOOP;
 FOREACH tab IN ARRAY ARRAY['works','work_branches','work_nodes','work_revisions','node_versions','text_versions','revision_parents'] LOOP
  EXECUTE format('GRANT SELECT ON public.%I TO vega_app,vega_worker',tab);
  EXECUTE format('GRANT INSERT ON public.%I TO vega_app',tab);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
  EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',tab);
  EXECUTE format('CREATE POLICY company_scope ON public.%I TO vega_app,vega_worker USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
  EXECUTE format('CREATE POLICY maintenance ON public.%I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 END LOOP;
END $$;
GRANT UPDATE(title,state) ON works TO vega_app;
GRANT UPDATE(name,head_revision_id) ON work_branches TO vega_app;
CREATE FUNCTION validate_snapshot_manifest() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE item jsonb; actual_parent jsonb; revision public.work_revisions%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='work_revisions' THEN revision=NEW; ELSE SELECT * INTO revision FROM public.work_revisions WHERE id=NEW.revision_id; END IF;
 IF NOT (revision.manifest ? 'nodes' AND revision.manifest ? 'parents') THEN RAISE EXCEPTION 'Manifest arrays required' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.node_versions WHERE revision_id=revision.id)<>jsonb_array_length(revision.manifest->'nodes') THEN RAISE EXCEPTION 'Incomplete snapshot' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.node_versions WHERE revision_id=revision.id AND kind='root')<>1 THEN RAISE EXCEPTION 'One snapshot root required' USING ERRCODE='23514'; END IF;
 IF (SELECT count(DISTINCT entry->>'id') FROM jsonb_array_elements(revision.manifest->'nodes') AS entry)<>jsonb_array_length(revision.manifest->'nodes') THEN RAISE EXCEPTION 'Duplicate manifest node' USING ERRCODE='23514'; END IF;
 FOR item IN SELECT * FROM jsonb_array_elements(revision.manifest->'nodes') LOOP
  IF NOT EXISTS(SELECT 1 FROM public.node_versions n LEFT JOIN public.text_versions t ON t.organization_id=n.organization_id AND t.project_id=n.project_id AND t.work_id=n.work_id AND t.revision_id=n.revision_id AND t.node_id=n.node_id
    WHERE n.revision_id=revision.id AND n.node_id=(item->>'id')::uuid AND n.kind=item->>'kind' AND n.position=(item->>'position')::integer AND n.parent_node_id IS NOT DISTINCT FROM (item->>'parentId')::uuid AND n.canonical_hash=item->>'hash' AND t.canonical_hash IS NOT DISTINCT FROM item->>'textHash') THEN RAISE EXCEPTION 'Snapshot manifest mismatch' USING ERRCODE='23514'; END IF;
 END LOOP;
 SELECT coalesce(jsonb_agg(parent_revision_id::text ORDER BY parent_order),'[]'::jsonb) INTO actual_parent FROM public.revision_parents WHERE revision_id=revision.id;
 IF actual_parent IS DISTINCT FROM revision.manifest->'parents' THEN RAISE EXCEPTION 'Snapshot parent mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER complete_snapshot AFTER INSERT ON work_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_snapshot_manifest();

CREATE CONSTRAINT TRIGGER complete_node_snapshot AFTER INSERT ON node_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_snapshot_manifest();
CREATE CONSTRAINT TRIGGER complete_text_snapshot AFTER INSERT ON text_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_snapshot_manifest();
CREATE CONSTRAINT TRIGGER complete_parent_snapshot AFTER INSERT ON revision_parents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_snapshot_manifest();
