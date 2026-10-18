ALTER TABLE outbox_events ADD FOREIGN KEY(organization_id) REFERENCES organizations(id);
ALTER TABLE business_operations ADD FOREIGN KEY(organization_id) REFERENCES organizations(id);
ALTER TABLE business_operations ADD FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id);
ALTER TABLE document_commands ADD FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id);
ALTER TABLE outbox_events ADD CONSTRAINT event_payload_shape CHECK(payload ? 'licenseId' AND payload ? 'assetVersionId' AND (payload->>'assetVersionId')::uuid=aggregate_id AND jsonb_typeof(payload->'licenseId')='string');
CREATE FUNCTION freeze_idempotency_result() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.state='completed' THEN RAISE EXCEPTION 'Immutable idempotency result' USING ERRCODE='23514'; END IF;RETURN NEW;END $$;
CREATE TRIGGER freeze_idempotency BEFORE UPDATE OR DELETE ON idempotency_records FOR EACH ROW EXECUTE FUNCTION freeze_idempotency_result();
