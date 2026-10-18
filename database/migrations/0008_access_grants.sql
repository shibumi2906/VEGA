CREATE TABLE access_grants (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 principal_kind text NOT NULL CHECK(principal_kind IN ('user','service')), principal_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('projects.create','projects.read','projects.manage','access.manage','works.read','works.write','works.approve','audit.read')),
 effect text NOT NULL CHECK(effect IN ('allow','deny')),
 project_id uuid, work_id uuid, module text CHECK(module IS NULL OR module ~ '^[a-z][a-z0-9_-]{0,63}$'),
 expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
 CHECK(work_id IS NULL OR project_id IS NOT NULL),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE INDEX access_grants_principal ON access_grants(organization_id,principal_kind,principal_id,action);
CREATE FUNCTION check_grant_principal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.principal_kind='user' THEN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=NEW.principal_id AND organization_id=NEW.organization_id) THEN RAISE EXCEPTION 'Invalid grant principal' USING ERRCODE='23503'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.service_accounts WHERE id=NEW.principal_id AND organization_id=NEW.organization_id) THEN RAISE EXCEPTION 'Invalid grant principal' USING ERRCODE='23503'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER access_grant_principal BEFORE INSERT OR UPDATE ON access_grants FOR EACH ROW EXECUTE FUNCTION check_grant_principal();
GRANT SELECT,INSERT,DELETE ON access_grants TO vega_app;
