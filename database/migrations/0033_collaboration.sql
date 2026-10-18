CREATE TABLE collaboration_state (
 organization_id uuid NOT NULL, document_id uuid PRIMARY KEY, epoch uuid NOT NULL,
 sequence integer NOT NULL DEFAULT 0 CHECK(sequence>=0), state bytea NOT NULL CHECK(octet_length(state)<=2097152),
 owner_id uuid NOT NULL, fencing_token bigint NOT NULL DEFAULT 1, lease_until timestamptz NOT NULL,
 UNIQUE(organization_id,document_id),
 FOREIGN KEY(organization_id,document_id) REFERENCES working_documents(organization_id,id)
);
CREATE TABLE collaboration_updates (
 organization_id uuid NOT NULL, document_id uuid NOT NULL, epoch uuid NOT NULL,
 message_id uuid NOT NULL, sequence integer NOT NULL CHECK(sequence>0), update_hash text NOT NULL,
 update_bytes bytea NOT NULL CHECK(octet_length(update_bytes)<=65536), actor_id uuid NOT NULL,
 fencing_token bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(document_id,epoch,message_id), UNIQUE(document_id,epoch,sequence),
 FOREIGN KEY(organization_id,document_id) REFERENCES collaboration_state(organization_id,document_id)
);
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['collaboration_state','collaboration_updates'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE ON collaboration_state TO vega_app;
CREATE TRIGGER immutable_collaboration_update BEFORE UPDATE OR DELETE ON collaboration_updates FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
CREATE FUNCTION guard_collaboration_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM collaboration_state WHERE document_id=NEW.document_id AND epoch=NEW.epoch AND sequence=NEW.sequence AND fencing_token=NEW.fencing_token AND lease_until>clock_timestamp()) THEN
 RAISE EXCEPTION 'STALE_COLLABORATION_FENCE'; END IF; RETURN NEW; END $$;
CREATE TRIGGER collaboration_fence BEFORE INSERT ON collaboration_updates FOR EACH ROW EXECUTE FUNCTION guard_collaboration_update();
