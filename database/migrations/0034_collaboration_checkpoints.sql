CREATE TABLE collaboration_payloads (
 organization_id uuid NOT NULL, document_id uuid NOT NULL, epoch uuid NOT NULL, message_id uuid NOT NULL,
 sequence integer NOT NULL, bytes bytea NOT NULL CHECK(octet_length(bytes)<=65536),
 PRIMARY KEY(document_id,epoch,message_id),
 FOREIGN KEY(document_id,epoch,message_id) REFERENCES collaboration_updates(document_id,epoch,message_id)
);
INSERT INTO collaboration_payloads SELECT organization_id,document_id,epoch,message_id,sequence,update_bytes FROM collaboration_updates;
ALTER TABLE collaboration_updates DROP COLUMN update_bytes;
CREATE TABLE collaboration_checkpoints (
 organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,document_id uuid NOT NULL,
 epoch uuid NOT NULL,sequence integer NOT NULL,revision_id uuid NOT NULL,state bytea NOT NULL CHECK(octet_length(state)<=2097152),
 fencing_token bigint NOT NULL,actor_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(document_id,epoch,sequence),
 FOREIGN KEY(organization_id,document_id) REFERENCES working_documents(organization_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id) REFERENCES work_revisions(organization_id,project_id,work_id,id)
);
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['collaboration_payloads','collaboration_checkpoints'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
CREATE TRIGGER checkpoint_fence BEFORE INSERT ON collaboration_checkpoints FOR EACH ROW EXECUTE FUNCTION guard_collaboration_update();
CREATE TRIGGER immutable_text_checkpoint BEFORE UPDATE OR DELETE ON collaboration_checkpoints FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
GRANT DELETE ON collaboration_payloads TO vega_app;
CREATE FUNCTION guard_text_compaction() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM collaboration_checkpoints WHERE document_id=OLD.document_id AND epoch=OLD.epoch AND sequence>=OLD.sequence) THEN RAISE EXCEPTION 'CHECKPOINT_REQUIRED'; END IF; RETURN OLD; END $$;
CREATE TRIGGER safe_text_compaction BEFORE DELETE ON collaboration_payloads FOR EACH ROW EXECUTE FUNCTION guard_text_compaction();
ALTER TABLE outbox_events DROP CONSTRAINT outbox_events_type_check;
ALTER TABLE outbox_events ADD CHECK(type IN ('rights.license.created','works.revision.created'));
