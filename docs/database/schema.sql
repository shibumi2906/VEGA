-- HISTORICAL PROTOTYPE ONLY: incomplete invariants; do not run as application migrations.
-- Production migrations: database/migrations in the repository root. Target: PostgreSQL 17.
-- VEGA physical schema prototype 1.0
-- PostgreSQL 16+

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS vega;
SET search_path TO vega, public;

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleting')),
  settings jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role_code text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','expired')),
  permissions jsonb NOT NULL DEFAULT '[]',
  expires_at timestamptz,
  UNIQUE (organization_id,user_id)
);

CREATE TABLE rights_holders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  holder_type text NOT NULL CHECK (holder_type IN ('person','legal_entity')),
  legal_name text NOT NULL,
  registration_data jsonb NOT NULL DEFAULT '{}',
  UNIQUE (organization_id,id)
);

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  title text NOT NULL,
  primary_language text NOT NULL,
  rights_holder_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','deleting')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,rights_holder_id) REFERENCES rights_holders(organization_id,id)
);

CREATE TABLE project_approvers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_to timestamptz,
  changed_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL,
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE UNIQUE INDEX project_one_active_approver_idx
  ON project_approvers(project_id) WHERE valid_to IS NULL;

CREATE TABLE story_seeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  synopsis text,
  story text,
  environment text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','generating','completed')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (project_id,version),
  CHECK (synopsis IS NOT NULL OR story IS NOT NULL),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE assumptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  seed_id uuid NOT NULL,
  statement text NOT NULL,
  source_refs jsonb NOT NULL DEFAULT '[]',
  impact text NOT NULL,
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','accepted','modified','rejected')),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,seed_id) REFERENCES story_seeds(organization_id,id)
);

CREATE TABLE canon_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (project_id,name),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE story_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  entity_type text NOT NULL,
  stable_key text NOT NULL,
  current_name text NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (project_id,stable_key),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE entity_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  entity_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  content_hash text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (entity_id,version),
  FOREIGN KEY (organization_id,entity_id) REFERENCES story_entities(organization_id,id)
);

CREATE TABLE canon_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  subject_entity_id uuid NOT NULL,
  predicate text NOT NULL,
  value jsonb NOT NULL,
  story_time jsonb,
  source_refs jsonb NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','conflicted','retired')),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,branch_id) REFERENCES canon_branches(organization_id,id),
  FOREIGN KEY (organization_id,subject_entity_id) REFERENCES story_entities(organization_id,id)
);

CREATE TABLE canon_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  manifest jsonb NOT NULL,
  manifest_hash text NOT NULL,
  approved_by uuid NOT NULL REFERENCES users(id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (branch_id,manifest_hash),
  FOREIGN KEY (organization_id,branch_id) REFERENCES canon_branches(organization_id,id)
);

CREATE TABLE works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  primary_language text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE work_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  work_id uuid NOT NULL,
  name text NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (work_id,name),
  FOREIGN KEY (organization_id,work_id) REFERENCES works(organization_id,id)
);

CREATE TABLE work_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  canon_snapshot_id uuid NOT NULL,
  revision_no integer NOT NULL CHECK (revision_no > 0),
  parent_revision_ids uuid[] NOT NULL DEFAULT '{}',
  state text NOT NULL DEFAULT 'working' CHECK (state IN ('working','editing','approved','release_preparation','released','archived')),
  content_hash text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (branch_id,revision_no),
  FOREIGN KEY (organization_id,branch_id) REFERENCES work_branches(organization_id,id),
  FOREIGN KEY (organization_id,canon_snapshot_id) REFERENCES canon_snapshots(organization_id,id)
);

CREATE TABLE structural_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  work_id uuid NOT NULL,
  node_type text NOT NULL,
  stable_key text NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (work_id,stable_key),
  FOREIGN KEY (organization_id,work_id) REFERENCES works(organization_id,id)
);

CREATE TABLE node_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  node_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  parent_node_id uuid,
  display_order numeric(20,8) NOT NULL,
  display_number text,
  payload jsonb NOT NULL DEFAULT '{}',
  content_hash text NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (revision_id,node_id),
  FOREIGN KEY (organization_id,node_id) REFERENCES structural_nodes(organization_id,id),
  FOREIGN KEY (organization_id,revision_id) REFERENCES work_revisions(organization_id,id),
  FOREIGN KEY (organization_id,parent_node_id) REFERENCES structural_nodes(organization_id,id)
);

CREATE TABLE text_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  node_version_id uuid NOT NULL,
  semantic_type text NOT NULL,
  block_order numeric(20,8) NOT NULL,
  language text NOT NULL,
  direction text NOT NULL DEFAULT 'auto' CHECK (direction IN ('ltr','rtl','auto')),
  structured_content jsonb NOT NULL,
  plain_text text NOT NULL,
  content_hash text NOT NULL,
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,node_version_id) REFERENCES node_versions(organization_id,id)
);

CREATE TABLE scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  node_id uuid NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (node_id),
  FOREIGN KEY (organization_id,node_id) REFERENCES structural_nodes(organization_id,id)
);

CREATE TABLE scene_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  scene_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  title text NOT NULL,
  summary text,
  beat text NOT NULL,
  story_function text,
  time_of_day text,
  environment text,
  target_duration_seconds numeric(12,3),
  UNIQUE (organization_id,id),
  UNIQUE (scene_id,revision_id),
  FOREIGN KEY (organization_id,scene_id) REFERENCES scenes(organization_id,id),
  FOREIGN KEY (organization_id,revision_id) REFERENCES work_revisions(organization_id,id)
);

CREATE TABLE shots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  scene_id uuid NOT NULL,
  stable_key text NOT NULL,
  UNIQUE (organization_id,id),
  UNIQUE (scene_id,stable_key),
  FOREIGN KEY (organization_id,scene_id) REFERENCES scenes(organization_id,id)
);

CREATE TABLE shot_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  shot_id uuid NOT NULL,
  scene_version_id uuid NOT NULL,
  shot_number text NOT NULL,
  location text NOT NULL,
  shot_size text,
  camera_instruction jsonb NOT NULL DEFAULT '{}',
  action text NOT NULL,
  start_seconds numeric(12,3) NOT NULL CHECK (start_seconds >= 0),
  end_seconds numeric(12,3) NOT NULL CHECK (end_seconds >= start_seconds),
  sound_cues jsonb NOT NULL DEFAULT '[]',
  plot_development text,
  gag text,
  comment text,
  UNIQUE (organization_id,id),
  UNIQUE (scene_version_id,shot_number),
  FOREIGN KEY (organization_id,shot_id) REFERENCES shots(organization_id,id),
  FOREIGN KEY (organization_id,scene_version_id) REFERENCES scene_versions(organization_id,id)
);

CREATE TABLE format_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  code text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  rules jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,code,version)
);

CREATE TABLE adaptations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  target_work_id uuid NOT NULL,
  source_revision_ids uuid[] NOT NULL,
  canon_snapshot_id uuid NOT NULL,
  format_profile_id uuid NOT NULL,
  mandate jsonb NOT NULL DEFAULT '{}',
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id),
  FOREIGN KEY (organization_id,target_work_id) REFERENCES works(organization_id,id),
  FOREIGN KEY (organization_id,canon_snapshot_id) REFERENCES canon_snapshots(organization_id,id),
  FOREIGN KEY (organization_id,format_profile_id) REFERENCES format_profiles(organization_id,id)
);

CREATE TABLE dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  source_ref jsonb NOT NULL,
  consumer_ref jsonb NOT NULL,
  relation_type text NOT NULL,
  freshness text NOT NULL DEFAULT 'current' CHECK (freshness IN ('current','analysis_required','accepted_exception')),
  UNIQUE (organization_id,id)
);

CREATE TABLE narrative_graphs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  work_revision_id uuid NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  entry_node_id uuid,
  UNIQUE (organization_id,id),
  UNIQUE (work_revision_id),
  FOREIGN KEY (organization_id,work_revision_id) REFERENCES work_revisions(organization_id,id)
);

CREATE TABLE narrative_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  node_type text NOT NULL CHECK (node_type IN ('scene','event','choice','condition','ending')),
  title text NOT NULL,
  content_ref jsonb NOT NULL,
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,graph_id) REFERENCES narrative_graphs(organization_id,id)
);

ALTER TABLE narrative_graphs ADD CONSTRAINT narrative_entry_node_fk
  FOREIGN KEY (organization_id,entry_node_id) REFERENCES narrative_nodes(organization_id,id);

CREATE TABLE narrative_edges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  graph_id uuid NOT NULL,
  from_node_id uuid NOT NULL,
  to_node_id uuid NOT NULL,
  label text,
  condition jsonb,
  effects jsonb NOT NULL DEFAULT '[]',
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,graph_id) REFERENCES narrative_graphs(organization_id,id),
  FOREIGN KEY (organization_id,from_node_id) REFERENCES narrative_nodes(organization_id,id),
  FOREIGN KEY (organization_id,to_node_id) REFERENCES narrative_nodes(organization_id,id)
);

CREATE TABLE blobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  storage_key text NOT NULL,
  sha256 text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size >= 0),
  mime_verified text NOT NULL,
  quarantine_state text NOT NULL DEFAULT 'pending' CHECK (quarantine_state IN ('pending','clean','blocked')),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,sha256)
);

CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE asset_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  blob_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  metadata jsonb NOT NULL DEFAULT '{}',
  approval_status text NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft','approved','blocked')),
  UNIQUE (organization_id,id),
  UNIQUE (asset_id,version),
  FOREIGN KEY (organization_id,asset_id) REFERENCES assets(organization_id,id),
  FOREIGN KEY (organization_id,blob_id) REFERENCES blobs(organization_id,id)
);

CREATE TABLE licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  asset_version_id uuid NOT NULL,
  rights_holder_id uuid,
  evidence_blob_id uuid,
  terms jsonb NOT NULL,
  verification_status text NOT NULL DEFAULT 'unknown' CHECK (verification_status IN ('unknown','verified','blocked')),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,asset_version_id) REFERENCES asset_versions(organization_id,id),
  FOREIGN KEY (organization_id,rights_holder_id) REFERENCES rights_holders(organization_id,id),
  FOREIGN KEY (organization_id,evidence_blob_id) REFERENCES blobs(organization_id,id)
);

CREATE TABLE generation_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  input_manifest_hash text NOT NULL,
  requested_formats jsonb NOT NULL,
  requested_languages jsonb NOT NULL,
  cost_cap numeric(14,4) NOT NULL CHECK (cost_cap >= 0),
  state text NOT NULL DEFAULT 'queued',
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  batch_id uuid,
  project_id uuid NOT NULL,
  capability text NOT NULL,
  idempotency_key text NOT NULL,
  input_manifest jsonb NOT NULL,
  input_manifest_hash text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','policy_check','running','waiting_external','validating','waiting_user','completed','failed','cancelled')),
  stage text NOT NULL DEFAULT 'queued',
  progress numeric(5,2) NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  estimated_cost numeric(14,4),
  actual_cost numeric(14,4),
  output_refs jsonb NOT NULL DEFAULT '[]',
  error_code text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,created_by,capability,idempotency_key),
  FOREIGN KEY (organization_id,batch_id) REFERENCES generation_batches(organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE language_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  work_id uuid NOT NULL,
  language text NOT NULL CHECK (language IN ('en','de','fr','es','pt','tr','id','ar','zh','ja','th','vi','ko','hi','it','ru','sw','ha','am')),
  source_revision_id uuid NOT NULL,
  target_revision_id uuid,
  status text NOT NULL DEFAULT 'working' CHECK (status IN ('working','editing','approved','release_preparation','released','archived','stale')),
  UNIQUE (organization_id,id),
  UNIQUE (work_id,language,source_revision_id),
  FOREIGN KEY (organization_id,work_id) REFERENCES works(organization_id,id),
  FOREIGN KEY (organization_id,source_revision_id) REFERENCES work_revisions(organization_id,id),
  FOREIGN KEY (organization_id,target_revision_id) REFERENCES work_revisions(organization_id,id)
);

CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  target_ref jsonb NOT NULL,
  target_hash text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','rejected','changes_requested')),
  checks_manifest_hash text,
  reason text,
  decided_by uuid NOT NULL REFERENCES users(id),
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id)
);

CREATE TABLE production_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  code text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  parameters jsonb NOT NULL,
  approved_at timestamptz,
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,code,version)
);

CREATE TABLE releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  work_revision_id uuid NOT NULL,
  canon_snapshot_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  language text NOT NULL,
  market text NOT NULL,
  manifest jsonb NOT NULL,
  manifest_hash text NOT NULL,
  artifact_blob_id uuid NOT NULL,
  artifact_hash text NOT NULL,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','revoked')),
  approved_by uuid NOT NULL REFERENCES users(id),
  released_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,artifact_hash),
  FOREIGN KEY (organization_id,project_id) REFERENCES projects(organization_id,id),
  FOREIGN KEY (organization_id,work_revision_id) REFERENCES work_revisions(organization_id,id),
  FOREIGN KEY (organization_id,canon_snapshot_id) REFERENCES canon_snapshots(organization_id,id),
  FOREIGN KEY (organization_id,profile_id) REFERENCES production_profiles(organization_id,id),
  FOREIGN KEY (organization_id,artifact_blob_id) REFERENCES blobs(organization_id,id)
);

CREATE TABLE distribution_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  release_id uuid NOT NULL,
  channel_code text NOT NULL,
  idempotency_key text NOT NULL,
  package_manifest jsonb NOT NULL,
  external_id text,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','published','failed','revoked')),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,channel_code,idempotency_key),
  FOREIGN KEY (organization_id,release_id) REFERENCES releases(organization_id,id)
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  target_ref jsonb NOT NULL,
  outcome text NOT NULL,
  correlation_id uuid NOT NULL,
  safe_metadata jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  aggregate_version integer NOT NULL CHECK (aggregate_version > 0),
  event_type text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX projects_org_status_idx ON projects(organization_id,status,created_at DESC);
CREATE INDEX node_versions_tree_idx ON node_versions(revision_id,parent_node_id,display_order);
CREATE INDEX shot_versions_timing_idx ON shot_versions(scene_version_id,start_seconds,end_seconds);
CREATE INDEX dependencies_source_gin_idx ON dependencies USING gin(source_ref);
CREATE INDEX dependencies_consumer_gin_idx ON dependencies USING gin(consumer_ref);
CREATE INDEX jobs_org_state_idx ON generation_jobs(organization_id,state,created_at);
CREATE INDEX audit_org_time_idx ON audit_events(organization_id,occurred_at DESC);
CREATE INDEX outbox_unpublished_idx ON outbox_events(created_at) WHERE published_at IS NULL;

COMMENT ON SCHEMA vega IS 'VEGA 1.0 physical prototype. Open ADRs must be closed before production migration freeze.';
