CREATE TABLE outbox_events (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,aggregate_id uuid NOT NULL,aggregate_version integer NOT NULL CHECK(aggregate_version>0),
 type text NOT NULL CHECK(type='rights.license.created'),schema_version integer NOT NULL CHECK(schema_version=1),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),correlation_id text NOT NULL,causation_id uuid,actor_id uuid NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),UNIQUE(organization_id,aggregate_id,aggregate_version),UNIQUE(organization_id,id)
);
CREATE TABLE outbox_delivery(event_id uuid PRIMARY KEY,organization_id uuid NOT NULL,attempts integer NOT NULL DEFAULT 0,acknowledged_at timestamptz,FOREIGN KEY(organization_id,event_id) REFERENCES outbox_events(organization_id,id));
CREATE TABLE inbox_receipts(consumer text NOT NULL,organization_id uuid NOT NULL,event_id uuid NOT NULL,received_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(consumer,organization_id,event_id),FOREIGN KEY(organization_id,event_id) REFERENCES outbox_events(organization_id,id));
CREATE TABLE license_projection(consumer text NOT NULL,organization_id uuid NOT NULL,aggregate_id uuid NOT NULL,version integer NOT NULL,license_id uuid NOT NULL,effect_count integer NOT NULL,PRIMARY KEY(consumer,organization_id,aggregate_id));
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['outbox_events','outbox_delivery','inbox_receipts','license_projection'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE(attempts,acknowledged_at) ON outbox_delivery TO vega_app;
GRANT UPDATE(version,license_id,effect_count) ON license_projection TO vega_app;
CREATE TRIGGER immutable_outbox BEFORE UPDATE OR DELETE ON outbox_events FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
CREATE TRIGGER immutable_receipt BEFORE UPDATE OR DELETE ON inbox_receipts FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
ALTER TABLE audit_events DROP CONSTRAINT audit_events_target_kind_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_target_kind_check CHECK(target_kind IN ('session','grant','project','license'));
CREATE FUNCTION emit_license_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE event_id uuid:=gen_random_uuid(); actor uuid:=nullif(current_setting('vega.actor_id',true),'')::uuid;corr text:=coalesce(nullif(current_setting('vega.correlation_id',true),''),gen_random_uuid()::text);
BEGIN
 IF NEW.organization_id IS DISTINCT FROM public.current_company() OR actor IS NULL THEN RAISE EXCEPTION 'Trusted event context required'; END IF;
 INSERT INTO public.outbox_events(id,organization_id,aggregate_id,aggregate_version,type,schema_version,correlation_id,actor_id,payload) VALUES(event_id,NEW.organization_id,NEW.asset_version_id,NEW.version,'rights.license.created',1,corr,actor,jsonb_build_object('licenseId',NEW.id,'assetVersionId',NEW.asset_version_id));
 INSERT INTO public.outbox_delivery(event_id,organization_id) VALUES(event_id,NEW.organization_id);
 INSERT INTO public.audit_events(organization_id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id) VALUES(NEW.organization_id,'user',actor,'rights.license.created','license',NEW.id,'allow',corr);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION emit_license_event() FROM PUBLIC;
CREATE TRIGGER license_event AFTER INSERT ON license_versions FOR EACH ROW EXECUTE FUNCTION emit_license_event();
