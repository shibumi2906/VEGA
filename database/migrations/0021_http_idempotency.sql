CREATE TABLE business_operations(id uuid PRIMARY KEY,organization_id uuid NOT NULL,actor_id uuid NOT NULL,scope text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(organization_id,id));
CREATE TABLE idempotency_records(organization_id uuid NOT NULL,actor_id uuid NOT NULL,scope text NOT NULL,key text NOT NULL,request_hash text NOT NULL CHECK(request_hash~'^[a-f0-9]{64}$'),operation_id uuid NOT NULL,state text NOT NULL CHECK(state IN ('processing','completed')),result jsonb,empty_result boolean NOT NULL DEFAULT false,http_status integer NOT NULL DEFAULT 200,expires_at timestamptz NOT NULL,PRIMARY KEY(organization_id,actor_id,scope,key),FOREIGN KEY(organization_id,operation_id) REFERENCES business_operations(organization_id,id));
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['business_operations','idempotency_records'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE(state,result,empty_result,http_status) ON idempotency_records TO vega_app;
CREATE TRIGGER immutable_operation BEFORE UPDATE OR DELETE ON business_operations FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
