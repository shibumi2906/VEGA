-- Only non-secret notification templates are durable. Never store raw one-time links here.
CREATE TABLE identity_notifications (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  recipient text NOT NULL,
  template text NOT NULL CHECK(template IN ('password_changed','password_reset','email_change_requested','email_changed')),
  delivery_state text NOT NULL DEFAULT 'pending' CHECK(delivery_state IN ('pending','sent','failed')),
  created_at timestamptz NOT NULL,
  sent_at timestamptz,
  FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id)
);
CREATE INDEX identity_notifications_pending ON identity_notifications(created_at,id) WHERE delivery_state<>'sent';
GRANT SELECT,INSERT,UPDATE ON identity_notifications TO vega_app;
