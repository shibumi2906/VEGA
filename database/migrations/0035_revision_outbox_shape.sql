ALTER TABLE outbox_events DROP CONSTRAINT event_payload_shape;
ALTER TABLE outbox_events ADD CONSTRAINT event_payload_shape CHECK(
 (type='rights.license.created' AND payload ? 'licenseId' AND payload ? 'assetVersionId' AND (payload->>'assetVersionId')::uuid=aggregate_id AND jsonb_typeof(payload->'licenseId')='string') OR
 (type='works.revision.created' AND payload ?& ARRAY['revisionId','hash','documentId','epoch','sequence'] AND (payload->>'revisionId')::uuid=aggregate_id AND length(payload->>'hash')=64 AND (payload->>'sequence')::integer>=0)
);
