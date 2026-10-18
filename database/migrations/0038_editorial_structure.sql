CREATE TABLE screenplay_commands(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,document_id uuid NOT NULL,epoch uuid NOT NULL,version integer NOT NULL,sequence integer NOT NULL,
 actor_id uuid NOT NULL,command jsonb NOT NULL CHECK(octet_length(command::text)<=10000),
 before_structure jsonb NOT NULL CHECK(jsonb_typeof(before_structure)='array' AND octet_length(before_structure::text)<=2097152),
 UNIQUE(document_id,version),FOREIGN KEY(organization_id,document_id) REFERENCES working_documents(organization_id,id),FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id)
);
ALTER TABLE screenplay_commands ENABLE ROW LEVEL SECURITY;ALTER TABLE screenplay_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON screenplay_commands TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON screenplay_commands TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON screenplay_commands TO vega_app;
CREATE TRIGGER immutable_screenplay_command BEFORE UPDATE OR DELETE ON screenplay_commands FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
