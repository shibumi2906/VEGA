CREATE TABLE creative_requests (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, created_by uuid NOT NULL,
 request_key uuid NOT NULL, input_hash text NOT NULL, input jsonb NOT NULL,
 state text NOT NULL CHECK(state IN ('queued','counting','sending','received','completed','failed','unknown')),
 usage_day date NOT NULL DEFAULT (clock_timestamp() AT TIME ZONE 'UTC')::date,
 reserved_tokens integer NOT NULL CHECK(reserved_tokens BETWEEN 0 AND 200000),
 input_tokens integer NOT NULL DEFAULT 0 CHECK(input_tokens>=0), output_tokens integer NOT NULL DEFAULT 0 CHECK(output_tokens>=0),
 model text NOT NULL CHECK(model='gpt-6.1-sol'), max_output_tokens integer NOT NULL,
 provider_response_id text, received_output jsonb, artifact_refs jsonb NOT NULL DEFAULT '[]', error_code text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(organization_id,project_id,request_key), UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE INDEX creative_quota ON creative_requests(organization_id,usage_day);
ALTER TABLE creative_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE creative_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON creative_requests TO vega_app
 USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON creative_requests TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON creative_requests TO vega_app;
GRANT UPDATE(state,reserved_tokens,input_tokens,output_tokens,provider_response_id,received_output,artifact_refs,error_code,updated_at)
 ON creative_requests TO vega_app;
