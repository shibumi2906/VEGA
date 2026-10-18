CREATE FUNCTION audit_revision_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor uuid:=nullif(current_setting('vega.actor_id',true),'')::uuid;
BEGIN
 IF NEW.organization_id IS DISTINCT FROM public.current_company() OR NEW.actor_id IS DISTINCT FROM actor THEN RAISE EXCEPTION 'Trusted revision event context required';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.collaboration_checkpoints cp JOIN public.work_revisions r ON r.id=cp.revision_id AND r.organization_id=cp.organization_id WHERE cp.organization_id=NEW.organization_id AND cp.revision_id=NEW.aggregate_id AND cp.document_id=(NEW.payload->>'documentId')::uuid AND cp.epoch=(NEW.payload->>'epoch')::uuid AND cp.sequence=(NEW.payload->>'sequence')::integer AND r.canonical_hash=NEW.payload->>'hash') THEN RAISE EXCEPTION 'REVISION_EVENT_CHECKPOINT_REQUIRED';END IF;
 INSERT INTO public.audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id) VALUES(NEW.organization_id,'user',actor,'works.revision.created','revision',NEW.aggregate_id,'allow',NEW.correlation_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION audit_revision_event() FROM PUBLIC;
CREATE TRIGGER revision_event_audit AFTER INSERT ON outbox_events FOR EACH ROW WHEN(NEW.type='works.revision.created') EXECUTE FUNCTION audit_revision_event();
-- Backfill only missing evidence from durable trusted envelopes; never rewrite old audit rows.
INSERT INTO audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id)
 SELECT e.organization_id,'user',e.actor_id,e.type,'revision',e.aggregate_id,'allow',e.correlation_id FROM outbox_events e WHERE e.type='works.revision.created' AND NOT EXISTS(SELECT 1 FROM audit_events a WHERE a.organization_id=e.organization_id AND a.target_kind='revision' AND a.target_id=e.aggregate_id AND a.action=e.type);
