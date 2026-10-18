CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  token_digest text NOT NULL UNIQUE CHECK(token_digest ~ '^[0-9a-f]{64}$'),
  security_version integer NOT NULL,
  device_label text NOT NULL CHECK(length(device_label) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL CHECK(absolute_expires_at>created_at),
  revoked_at timestamptz,
  FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id)
);
CREATE INDEX auth_sessions_user ON auth_sessions(user_id,id);
CREATE TABLE identity_rate_limits (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK(attempts>0)
);
GRANT SELECT,INSERT,UPDATE ON auth_sessions,identity_rate_limits TO vega_app;
