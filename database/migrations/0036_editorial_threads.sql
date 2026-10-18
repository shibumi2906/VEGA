CREATE TABLE comment_threads(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,project_id uuid NOT NULL,work_id uuid NOT NULL,branch_id uuid NOT NULL,document_id uuid NOT NULL,epoch uuid NOT NULL,
 revision_id uuid NOT NULL,node_id uuid NOT NULL,start_anchor text NOT NULL,end_anchor text NOT NULL,fallback text NOT NULL CHECK(length(fallback)<=500),
 suggestion text CHECK(length(suggestion)<=10000),suggestion_state text NOT NULL CHECK(suggestion_state IN ('none','pending','accepted','rejected')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),version integer NOT NULL DEFAULT 1,author_id uuid NOT NULL,
 UNIQUE(organization_id,project_id,work_id,id),UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,branch_id) REFERENCES work_branches(organization_id,project_id,work_id,id),
 FOREIGN KEY(organization_id,document_id) REFERENCES working_documents(organization_id,id),
 FOREIGN KEY(organization_id,project_id,work_id,revision_id,node_id) REFERENCES node_versions(organization_id,project_id,work_id,revision_id,node_id),
 FOREIGN KEY(organization_id,author_id) REFERENCES users(organization_id,id)
);
CREATE TABLE comment_replies(id uuid PRIMARY KEY,organization_id uuid NOT NULL,thread_id uuid NOT NULL,author_id uuid NOT NULL,body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 10000),created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(organization_id,id),FOREIGN KEY(organization_id,thread_id) REFERENCES comment_threads(organization_id,id),FOREIGN KEY(organization_id,author_id) REFERENCES users(organization_id,id));
CREATE TABLE comment_mentions(organization_id uuid NOT NULL,reply_id uuid NOT NULL,user_id uuid NOT NULL,PRIMARY KEY(reply_id,user_id),FOREIGN KEY(organization_id,reply_id) REFERENCES comment_replies(organization_id,id),FOREIGN KEY(organization_id,user_id) REFERENCES users(organization_id,id));
CREATE TABLE comment_attachments(organization_id uuid NOT NULL,project_id uuid NOT NULL,reply_id uuid NOT NULL,asset_version_id uuid NOT NULL,PRIMARY KEY(reply_id,asset_version_id),FOREIGN KEY(organization_id,reply_id) REFERENCES comment_replies(organization_id,id),FOREIGN KEY(organization_id,project_id,asset_version_id) REFERENCES asset_versions(organization_id,project_id,id));
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['comment_threads','comment_replies','comment_mentions','comment_attachments'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY company_scope ON %I TO vega_app USING(organization_id=public.current_company()) WITH CHECK(organization_id=public.current_company())',tab);
 EXECUTE format('CREATE POLICY maintenance ON %I TO vega_migrator USING(true) WITH CHECK(true)',tab);EXECUTE format('GRANT SELECT,INSERT ON %I TO vega_app',tab);
END LOOP; END $$;
GRANT UPDATE(status,suggestion_state,version) ON comment_threads TO vega_app;
CREATE TRIGGER immutable_reply BEFORE UPDATE OR DELETE ON comment_replies FOR EACH ROW EXECUTE FUNCTION reject_version_mutation();
