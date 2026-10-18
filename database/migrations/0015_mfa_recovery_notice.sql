ALTER TABLE identity_notifications DROP CONSTRAINT identity_notifications_template_check;
ALTER TABLE identity_notifications ADD CONSTRAINT identity_notifications_template_check CHECK(template IN ('password_changed','password_reset','email_change_requested','email_changed','mfa_recovered'));
