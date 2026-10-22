-- Ordinary snapshots need the same durable event as collaboration barriers.
-- Existing collaboration envelopes retain their checkpoint check. Generic events
-- can only describe a revision authored in this transaction, with exact scope/hash.
CREATE OR REPLACE FUNCTION audit_revision_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=nullif(current_setting('vega.actor_id',true),'')::uuid;
BEGIN
 IF NEW.organization_id IS DISTINCT FROM public.current_company() OR NEW.actor_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Trusted revision event context required';END IF;
 IF NEW.payload->>'origin'='snapshot' THEN
  IF NOT EXISTS(SELECT 1 FROM work_revisions r JOIN revision_authors a ON a.revision_id=r.id AND a.organization_id=r.organization_id WHERE r.organization_id=NEW.organization_id AND r.id=NEW.aggregate_id AND r.created_txid=txid_current() AND a.actor_id=actor AND r.canonical_hash=NEW.payload->>'hash' AND r.project_id=(NEW.payload->>'projectId')::uuid AND r.work_id=(NEW.payload->>'workId')::uuid AND r.branch_id=(NEW.payload->>'branchId')::uuid AND r.branch_id=(NEW.payload->>'documentId')::uuid AND r.id=(NEW.payload->>'epoch')::uuid AND (NEW.payload->>'sequence')::integer=0) THEN RAISE EXCEPTION 'REVISION_EVENT_SNAPSHOT_REQUIRED';END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM collaboration_checkpoints cp JOIN work_revisions r ON r.id=cp.revision_id AND r.organization_id=cp.organization_id WHERE cp.organization_id=NEW.organization_id AND cp.revision_id=NEW.aggregate_id AND cp.document_id=(NEW.payload->>'documentId')::uuid AND cp.epoch=(NEW.payload->>'epoch')::uuid AND cp.sequence=(NEW.payload->>'sequence')::integer AND r.canonical_hash=NEW.payload->>'hash') THEN RAISE EXCEPTION 'REVISION_EVENT_CHECKPOINT_REQUIRED';END IF;
 END IF;
 INSERT INTO audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id) VALUES(NEW.organization_id,'user',actor,'works.revision.created','revision',NEW.aggregate_id,'allow',NEW.correlation_id);RETURN NEW;
END $$;
CREATE FUNCTION emit_snapshot_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE event_id uuid:=gen_random_uuid();actor uuid:=nullif(current_setting('vega.actor_id',true),'')::uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM outbox_events WHERE organization_id=NEW.organization_id AND aggregate_id=NEW.id AND type='works.revision.created') THEN
  INSERT INTO outbox_events(id,organization_id,aggregate_id,aggregate_version,type,schema_version,correlation_id,actor_id,payload) VALUES(event_id,NEW.organization_id,NEW.id,1,'works.revision.created',1,coalesce(nullif(current_setting('vega.correlation_id',true),''),event_id::text),actor,jsonb_build_object('revisionId',NEW.id,'hash',NEW.canonical_hash,'documentId',NEW.branch_id,'epoch',NEW.id,'sequence',0,'origin','snapshot','projectId',NEW.project_id,'workId',NEW.work_id,'branchId',NEW.branch_id));
  INSERT INTO outbox_delivery(event_id,organization_id) VALUES(event_id,NEW.organization_id);
 END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION emit_snapshot_event() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER snapshot_event_on_commit AFTER INSERT ON work_revisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION emit_snapshot_event();
CREATE TABLE impact_reports (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,event_id uuid NOT NULL UNIQUE,
 source_work_id uuid NOT NULL,source_revision_id uuid NOT NULL,report jsonb NOT NULL,canonical_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,event_id) REFERENCES outbox_events(organization_id,id),
 FOREIGN KEY(organization_id,project_id,source_work_id,source_revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
CREATE TABLE impact_stale_markers (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,report_id uuid NOT NULL,
 ref_hash text NOT NULL,consumer jsonb NOT NULL,depth integer NOT NULL CHECK(depth>0),
 PRIMARY KEY(report_id,ref_hash),FOREIGN KEY(organization_id,project_id,report_id) REFERENCES impact_reports(organization_id,project_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['impact_reports','impact_stale_markers'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
 EXECUTE format('CREATE TRIGGER immutable_%I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_version_mutation()',tab,tab);
END LOOP;END $$;
