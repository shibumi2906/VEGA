-- Local workspaces can share an encrypted Gemini key across their projects.
-- The application continues to require a project binding in team mode.
ALTER TABLE ai_credentials DROP CONSTRAINT ai_credentials_check;
ALTER TABLE ai_credentials ADD CONSTRAINT ai_credentials_openai_unscoped
 CHECK (provider <> 'openai' OR approved_project_id IS NULL);
