CREATE TABLE service_accounts (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE service_keys (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, account_id uuid NOT NULL,
 token_digest text NOT NULL UNIQUE CHECK(token_digest ~ '^[a-f0-9]{64}$'),
 scopes jsonb NOT NULL CHECK(jsonb_typeof(scopes)='array' AND jsonb_array_length(scopes) BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz,
 CHECK(expires_at>created_at),
 FOREIGN KEY(organization_id,account_id) REFERENCES service_accounts(organization_id,id)
);
CREATE TABLE service_audit (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 principal_kind text NOT NULL CHECK(principal_kind IN ('user','service')),
 principal_id uuid NOT NULL, action text NOT NULL, target_id uuid NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('allow','deny')),
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,INSERT,UPDATE ON service_accounts,service_keys TO vega_app;
GRANT SELECT,INSERT ON service_audit TO vega_app;
