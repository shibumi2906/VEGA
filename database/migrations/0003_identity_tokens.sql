CREATE TABLE identity_tokens (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('bootstrap','invite','reset','email_change')),
  token_digest text NOT NULL UNIQUE CHECK(token_digest ~ '^[0-9a-f]{64}$'),
  new_email text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
  consumed_at timestamptz,
  revoked_at timestamptz,
  delivered_at timestamptz,
  FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id),
  CHECK((purpose='email_change')=(new_email IS NOT NULL))
);
CREATE INDEX identity_tokens_user_purpose ON identity_tokens(user_id,purpose);
GRANT SELECT,INSERT,UPDATE ON identity_tokens TO vega_app;
