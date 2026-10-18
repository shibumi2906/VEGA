CREATE TABLE organizations (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 200),
  is_primary boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX one_primary_organization ON organizations(is_primary) WHERE is_primary;
CREATE TABLE users (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  email_normalized text GENERATED ALWAYS AS (lower(btrim(normalize(email,NFKC)))) STORED,
  state text NOT NULL CHECK(state IN ('invited','active','blocked')),
  email_verified_at timestamptz,
  security_version integer NOT NULL DEFAULT 1 CHECK(security_version>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(email_normalized), UNIQUE(organization_id,id)
);
CREATE TABLE memberships (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL,
  role text NOT NULL CHECK(role IN ('admin','member')),
  state text NOT NULL CHECK(state IN ('invited','active','blocked')),
  UNIQUE(organization_id,user_id), UNIQUE(organization_id,id),
  FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id)
);
CREATE SCHEMA identity_private;
REVOKE ALL ON SCHEMA identity_private FROM PUBLIC;
CREATE TABLE identity_private.password_credentials (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  password_hash text NOT NULL CHECK(password_hash LIKE '$argon2id$v=19$%'),
  changed_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON identity_private.password_credentials FROM PUBLIC,vega_app,vega_worker;
-- Explicit authentication port; ordinary SELECT users never exposes credential data.
CREATE FUNCTION identity_private.credential_for(p_user uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,identity_private AS $$
  SELECT password_hash FROM identity_private.password_credentials WHERE user_id=p_user
$$;
CREATE FUNCTION identity_private.set_credential(p_user uuid,p_hash text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,identity_private AS $$
  INSERT INTO identity_private.password_credentials(user_id,password_hash) VALUES(p_user,p_hash)
  ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,changed_at=now()
$$;
REVOKE ALL ON FUNCTION identity_private.credential_for(uuid),identity_private.set_credential(uuid,text) FROM PUBLIC;
GRANT USAGE ON SCHEMA identity_private TO vega_app;
GRANT EXECUTE ON FUNCTION identity_private.credential_for(uuid),identity_private.set_credential(uuid,text) TO vega_app;
GRANT SELECT ON organizations TO vega_app;
GRANT SELECT,INSERT,UPDATE ON users,memberships TO vega_app;
CREATE TABLE identity_private.operator_audit (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
