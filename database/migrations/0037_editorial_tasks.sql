ALTER TABLE canon_checks ADD UNIQUE(organization_id,project_id,id);
CREATE TABLE editorial_tasks(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid,
 thread_id uuid,check_id uuid,issue_index integer CHECK(issue_index>=0),owner_id uuid NOT NULL,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 300),due_at timestamptz,priority text NOT NULL CHECK(priority IN ('low','normal','high')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','done','cancelled')),version integer NOT NULL DEFAULT 1,created_by uuid NOT NULL,
 CHECK((thread_id IS NOT NULL AND work_id IS NOT NULL AND check_id IS NULL AND issue_index IS NULL) OR (thread_id IS NULL AND check_id IS NOT NULL AND issue_index IS NOT NULL)),
 UNIQUE(organization_id,id),FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,thread_id) REFERENCES comment_threads(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,project_id,check_id) REFERENCES canon_checks(organization_id,project_id,id),
 FOREIGN KEY(organization_id,owner_id) REFERENCES users(organization_id,id),FOREIGN KEY(organization_id,created_by) REFERENCES users(organization_id,id)
);
CREATE TABLE notification_settings(organization_id uuid NOT NULL,user_id uuid NOT NULL,email_enabled boolean NOT NULL DEFAULT false,PRIMARY KEY(organization_id,user_id),FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id));
CREATE TABLE editorial_notifications(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid,recipient_id uuid NOT NULL,event_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('task_assigned','mentioned')),task_id uuid,reply_id uuid,
 read_at timestamptz,mail_state text NOT NULL DEFAULT 'pending' CHECK(mail_state IN ('pending','sending','sent','suppressed','reconciliation_required')),
 UNIQUE(organization_id,recipient_id,event_id,kind),
 FOREIGN KEY(organization_id,project_id) REFERENCES projects(organization_id,id),FOREIGN KEY(organization_id,project_id,work_id) REFERENCES works(organization_id,project_id,id),
 FOREIGN KEY(organization_id,recipient_id) REFERENCES users(organization_id,id),FOREIGN KEY(organization_id,task_id) REFERENCES editorial_tasks(organization_id,id),FOREIGN KEY(organization_id,reply_id) REFERENCES comment_replies(organization_id,id)
);
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['editorial_tasks','notification_settings','editorial_notifications'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE(status,version) ON editorial_tasks TO vega_app;
GRANT UPDATE(email_enabled) ON notification_settings TO vega_app;
GRANT UPDATE(read_at,mail_state) ON editorial_notifications TO vega_app;
