ALTER TABLE audit_events DROP CONSTRAINT audit_events_target_kind_check;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_target_kind_check CHECK(target_kind IN ('session','grant','project','service_key','account','license'));
