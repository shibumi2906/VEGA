ALTER TABLE work_revisions ADD UNIQUE(organization_id,id);
CREATE TABLE revision_projection(
 consumer text NOT NULL,organization_id uuid NOT NULL,revision_id uuid NOT NULL,canonical_hash text NOT NULL CHECK(length(canonical_hash)=64),effect_count integer NOT NULL CHECK(effect_count=1),
 PRIMARY KEY(consumer,organization_id,revision_id),FOREIGN KEY(organization_id,revision_id) REFERENCES work_revisions(organization_id,id)
);
ALTER TABLE revision_projection ENABLE ROW LEVEL SECURITY;ALTER TABLE revision_projection FORCE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON revision_projection TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company());
CREATE POLICY maintenance ON revision_projection TO vega_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT ON revision_projection TO vega_app;
CREATE TRIGGER immutable_revision_projection BEFORE UPDATE OR DELETE ON revision_projection FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
ALTER TABLE audit_events DROP CONSTRAINT audit_events_target_kind_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_target_kind_check CHECK(target_kind IN ('session','grant','project','service_key','account','license','revision'));
