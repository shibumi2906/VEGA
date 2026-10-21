CREATE TABLE ai_budgets (
 organization_id uuid NOT NULL, project_id uuid NOT NULL, currency text NOT NULL CHECK(currency='USD'),
 limit_micros bigint NOT NULL CHECK(limit_micros>=0), reserved_micros bigint NOT NULL DEFAULT 0 CHECK(reserved_micros>=0),
 spent_micros bigint NOT NULL DEFAULT 0 CHECK(spent_micros>=0), version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(organization_id,project_id), FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 CHECK(reserved_micros+spent_micros<=limit_micros)
);
CREATE TABLE ai_quotes (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,route jsonb NOT NULL,
 max_units integer NOT NULL CHECK(max_units BETWEEN 1 AND 10000),chunks integer NOT NULL CHECK(chunks BETWEEN 1 AND 100),
 max_micros bigint NOT NULL CHECK(max_micros>0),currency text NOT NULL CHECK(currency='USD'),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '15 minutes',
 UNIQUE(organization_id,project_id,id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id)
);
CREATE TABLE ai_reservations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,quote_id uuid NOT NULL,
 amount_micros bigint NOT NULL CHECK(amount_micros>0),actual_micros bigint CHECK(actual_micros>=0 AND actual_micros<=amount_micros),
 state text NOT NULL CHECK(state IN ('held','unknown','settled','released','compensated')),
 usage_id uuid,UNIQUE(organization_id,usage_id),UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,quote_id) REFERENCES ai_quotes(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id) REFERENCES ai_budgets(organization_id,project_id)
);
CREATE TABLE ai_money_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid NOT NULL,project_id uuid NOT NULL,reservation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('reserve','settle','release','unknown','compensate','reconcile')),
 micros bigint NOT NULL CHECK(micros>=0),currency text NOT NULL CHECK(currency='USD'),fake boolean NOT NULL DEFAULT true CHECK(fake),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(organization_id,project_id,reservation_id) REFERENCES ai_reservations(organization_id,project_id,id)
);
DO $$ DECLARE tab text;BEGIN FOREACH tab IN ARRAY ARRAY['ai_budgets','ai_quotes','ai_reservations','ai_money_entries'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP;END $$;
GRANT UPDATE(limit_micros,reserved_micros,spent_micros,version) ON ai_budgets TO vega_app;
GRANT UPDATE(state,actual_micros,usage_id) ON ai_reservations TO vega_app;
CREATE TRIGGER immutable_quote BEFORE UPDATE OR DELETE ON ai_quotes FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
CREATE TRIGGER immutable_money BEFORE UPDATE OR DELETE ON ai_money_entries FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
