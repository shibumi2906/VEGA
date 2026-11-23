ALTER TABLE ai_credentials ADD COLUMN provider text NOT NULL DEFAULT 'openai'
 CHECK (provider IN ('openai', 'gemini'));
ALTER TABLE ai_credentials ADD COLUMN approved_project_id uuid;
ALTER TABLE ai_credentials DROP CONSTRAINT ai_credentials_pkey;
ALTER TABLE ai_credentials ADD PRIMARY KEY (organization_id, provider);
-- Validate project membership and lifecycle in the service. A deleted project must not
-- be retained by its former provider configuration.
ALTER TABLE ai_credentials ADD CHECK (
 (provider = 'openai' AND approved_project_id IS NULL) OR
 (provider = 'gemini' AND (encrypted_key IS NULL OR approved_project_id IS NOT NULL))
);
GRANT UPDATE(approved_project_id) ON ai_credentials TO vega_app;
