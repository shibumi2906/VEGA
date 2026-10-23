CREATE TABLE webhook_subscriptions (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 endpoint text NOT NULL, event_type text NOT NULL CHECK(event_type IN ('distribution.published','distribution.recalled','distribution.unknown')),
 key_ref text NOT NULL, key_version integer NOT NULL CHECK(key_version>0), enabled boolean NOT NULL DEFAULT true,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),
 UNIQUE(key_ref),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
CREATE TABLE webhook_deliveries (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, subscription_id uuid NOT NULL,
 event_id uuid NOT NULL, payload jsonb NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','retry','delivered','dlq','cancelled')),
 attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(), lease_token uuid, lease_until timestamptz,
 last_error text, delivered_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(subscription_id,event_id), FOREIGN KEY(organization_id,project_id,subscription_id) REFERENCES webhook_subscriptions(organization_id,project_id,id)
);
CREATE INDEX webhook_due ON webhook_deliveries(organization_id,next_attempt_at) WHERE state IN ('pending','retry','sending');
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['webhook_subscriptions','webhook_deliveries'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',t);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',t);
END LOOP;END $$;
GRANT UPDATE(key_ref,key_version,enabled) ON webhook_subscriptions TO vega_app;
GRANT UPDATE(state,attempts,next_attempt_at,lease_token,lease_until,last_error,delivered_at) ON webhook_deliveries TO vega_app;
