CREATE TABLE language_layout_proofs (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,target_id uuid NOT NULL,text_hash text NOT NULL,profile jsonb NOT NULL,profile_hash text NOT NULL,result jsonb NOT NULL,pdf bytea,artifact_hash text,created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,project_id,id),
 FOREIGN KEY(organization_id,project_id,target_id) REFERENCES localization_targets(organization_id,project_id,id),
 FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
ALTER TABLE language_layout_proofs ENABLE ROW LEVEL SECURITY;ALTER TABLE language_layout_proofs FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON language_layout_proofs TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON language_layout_proofs TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON language_layout_proofs TO vega_app;
CREATE TRIGGER immutable_language_proof BEFORE UPDATE OR DELETE ON language_layout_proofs FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
ALTER TABLE localization_approvals ADD COLUMN proof_id uuid;
ALTER TABLE localization_approvals ADD FOREIGN KEY(organization_id,project_id,proof_id) REFERENCES language_layout_proofs(organization_id,project_id,id);
