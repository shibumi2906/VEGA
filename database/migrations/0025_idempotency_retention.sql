-- Controlled migration of metadata retention, without changing recorded business results.
ALTER TABLE idempotency_records DISABLE TRIGGER freeze_idempotency;
UPDATE idempotency_records r SET expires_at=greatest(r.expires_at,b.created_at+interval '7 days') FROM business_operations b WHERE b.id=r.operation_id;
ALTER TABLE idempotency_records ENABLE TRIGGER freeze_idempotency;
