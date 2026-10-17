-- VEGA: первый прототип базы данных
-- PostgreSQL 16+
-- Цель: проверить главные связи продукта до фиксации окончательной ER-модели.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS vega;
SET search_path TO vega, public;

CREATE TABLE organizations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'suspended', 'deleting')),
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
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('invited', 'active', 'suspended', 'expired')),
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, user_id)
);

CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    title text NOT NULL,
    description text,
    primary_language text NOT NULL DEFAULT 'ru',
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('draft', 'active', 'archived', 'deleting')),
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id)
);

CREATE TABLE canon_branches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL,
    parent_snapshot_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (project_id, name),
    FOREIGN KEY (organization_id, project_id)
        REFERENCES projects(organization_id, id)
);

CREATE TABLE story_entities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    entity_type text NOT NULL
        CHECK (entity_type IN ('character', 'location', 'object', 'organization', 'rule', 'other')),
    stable_key text NOT NULL,
    current_name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (project_id, stable_key),
    FOREIGN KEY (organization_id, project_id)
        REFERENCES projects(organization_id, id)
);

CREATE TABLE entity_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    entity_id uuid NOT NULL,
    version_no integer NOT NULL CHECK (version_no > 0),
    payload jsonb NOT NULL,
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'approved', 'retired')),
    content_hash text NOT NULL,
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (entity_id, version_no),
    FOREIGN KEY (organization_id, entity_id)
        REFERENCES story_entities(organization_id, id)
);

CREATE TABLE canon_facts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    subject_entity_id uuid NOT NULL,
    predicate text NOT NULL,
    value jsonb NOT NULL,
    story_time jsonb,
    source_ref jsonb NOT NULL,
    status text NOT NULL DEFAULT 'proposed'
        CHECK (status IN ('proposed', 'approved', 'conflicted', 'retired')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, branch_id)
        REFERENCES canon_branches(organization_id, id),
    FOREIGN KEY (organization_id, subject_entity_id)
        REFERENCES story_entities(organization_id, id)
);

CREATE TABLE canon_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    manifest jsonb NOT NULL,
    manifest_hash text NOT NULL,
    approved_by uuid NOT NULL REFERENCES users(id),
    approved_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (branch_id, manifest_hash),
    FOREIGN KEY (organization_id, branch_id)
        REFERENCES canon_branches(organization_id, id)
);

ALTER TABLE canon_branches
    ADD CONSTRAINT canon_branches_parent_snapshot_fk
    FOREIGN KEY (organization_id, parent_snapshot_id)
    REFERENCES canon_snapshots(organization_id, id);

CREATE TABLE works (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    kind text NOT NULL
        CHECK (kind IN ('screenplay', 'book', 'comic', 'coloring', 'learning', 'merch', 'storyboard', 'animatic', 'video')),
    title text NOT NULL,
    primary_language text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, project_id)
        REFERENCES projects(organization_id, id)
);

CREATE TABLE work_branches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    work_id uuid NOT NULL,
    name text NOT NULL,
    head_revision_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (work_id, name),
    FOREIGN KEY (organization_id, work_id)
        REFERENCES works(organization_id, id)
);

CREATE TABLE work_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    branch_id uuid NOT NULL,
    canon_snapshot_id uuid NOT NULL,
    revision_no integer NOT NULL CHECK (revision_no > 0),
    parent_revision_ids uuid[] NOT NULL DEFAULT '{}',
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'review', 'approved', 'released', 'superseded')),
    content_hash text NOT NULL,
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (branch_id, revision_no),
    FOREIGN KEY (organization_id, branch_id)
        REFERENCES work_branches(organization_id, id),
    FOREIGN KEY (organization_id, canon_snapshot_id)
        REFERENCES canon_snapshots(organization_id, id)
);

ALTER TABLE work_branches
    ADD CONSTRAINT work_branches_head_revision_fk
    FOREIGN KEY (organization_id, head_revision_id)
    REFERENCES work_revisions(organization_id, id);

CREATE TABLE structural_nodes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    work_id uuid NOT NULL,
    node_type text NOT NULL,
    stable_key text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (work_id, stable_key),
    FOREIGN KEY (organization_id, work_id)
        REFERENCES works(organization_id, id)
);

CREATE TABLE node_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    node_id uuid NOT NULL,
    revision_id uuid NOT NULL,
    parent_node_id uuid,
    display_order numeric(20, 8) NOT NULL,
    display_number text,
    payload jsonb NOT NULL DEFAULT '{}',
    content_hash text NOT NULL,
    UNIQUE (organization_id, id),
    UNIQUE (revision_id, node_id),
    FOREIGN KEY (organization_id, node_id)
        REFERENCES structural_nodes(organization_id, id),
    FOREIGN KEY (organization_id, revision_id)
        REFERENCES work_revisions(organization_id, id),
    FOREIGN KEY (organization_id, parent_node_id)
        REFERENCES structural_nodes(organization_id, id)
);

CREATE TABLE text_blocks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    node_version_id uuid NOT NULL,
    semantic_type text NOT NULL,
    block_order numeric(20, 8) NOT NULL,
    language text NOT NULL,
    direction text NOT NULL DEFAULT 'auto'
        CHECK (direction IN ('ltr', 'rtl', 'auto')),
    structured_content jsonb NOT NULL,
    plain_text text NOT NULL,
    content_hash text NOT NULL,
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, node_version_id)
        REFERENCES node_versions(organization_id, id)
);

CREATE TABLE dependencies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    source_ref jsonb NOT NULL,
    consumer_ref jsonb NOT NULL,
    relation_type text NOT NULL,
    refresh_policy text NOT NULL DEFAULT 'manual',
    freshness text NOT NULL DEFAULT 'current'
        CHECK (freshness IN ('current', 'analysis_required', 'accepted_exception')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id)
);

CREATE TABLE assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, project_id)
        REFERENCES projects(organization_id, id)
);

CREATE TABLE asset_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    version_no integer NOT NULL CHECK (version_no > 0),
    storage_key text NOT NULL,
    sha256 text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}',
    rights jsonb NOT NULL DEFAULT '{}',
    approval_status text NOT NULL DEFAULT 'draft'
        CHECK (approval_status IN ('draft', 'approved', 'blocked')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (asset_id, version_no),
    FOREIGN KEY (organization_id, asset_id)
        REFERENCES assets(organization_id, id)
);

CREATE TABLE generation_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    project_id uuid NOT NULL,
    capability text NOT NULL,
    idempotency_key text NOT NULL,
    input_manifest jsonb NOT NULL,
    input_manifest_hash text NOT NULL,
    state text NOT NULL DEFAULT 'queued'
        CHECK (state IN ('queued', 'running', 'waiting_review', 'completed', 'failed', 'cancelled')),
    estimated_cost numeric(14, 4),
    actual_cost numeric(14, 4),
    output_refs jsonb NOT NULL DEFAULT '[]',
    error_code text,
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, created_by, capability, idempotency_key),
    FOREIGN KEY (organization_id, project_id)
        REFERENCES projects(organization_id, id)
);

CREATE TABLE approvals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    target_ref jsonb NOT NULL,
    decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'changes_requested')),
    checks_manifest_hash text,
    reason text,
    decided_by uuid NOT NULL REFERENCES users(id),
    decided_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id)
);

CREATE TABLE releases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL,
    work_revision_id uuid NOT NULL,
    canon_snapshot_id uuid NOT NULL,
    language text NOT NULL,
    market text NOT NULL,
    profile_version text NOT NULL,
    manifest jsonb NOT NULL,
    manifest_hash text NOT NULL,
    artifact_storage_key text NOT NULL,
    artifact_hash text NOT NULL,
    status text NOT NULL DEFAULT 'published'
        CHECK (status IN ('published', 'revoked')),
    approved_by uuid NOT NULL REFERENCES users(id),
    released_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    UNIQUE (organization_id, artifact_hash),
    FOREIGN KEY (organization_id, work_revision_id)
        REFERENCES work_revisions(organization_id, id),
    FOREIGN KEY (organization_id, canon_snapshot_id)
        REFERENCES canon_snapshots(organization_id, id)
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
    aggregate_version integer NOT NULL,
    event_type text NOT NULL,
    schema_version integer NOT NULL DEFAULT 1,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz
);

CREATE INDEX projects_org_status_idx
    ON projects (organization_id, status, created_at DESC);
CREATE INDEX node_versions_revision_parent_order_idx
    ON node_versions (revision_id, parent_node_id, display_order);
CREATE INDEX text_blocks_node_order_idx
    ON text_blocks (node_version_id, block_order);
CREATE INDEX dependencies_source_idx
    ON dependencies USING gin (source_ref);
CREATE INDEX dependencies_consumer_idx
    ON dependencies USING gin (consumer_ref);
CREATE INDEX generation_jobs_org_state_idx
    ON generation_jobs (organization_id, state, created_at);
CREATE INDEX audit_events_org_time_idx
    ON audit_events (organization_id, occurred_at DESC);
CREATE INDEX outbox_events_unpublished_idx
    ON outbox_events (created_at) WHERE published_at IS NULL;

COMMENT ON SCHEMA vega IS
    'Прототип VEGA. Не финальная промышленная схема: открытые ADR/PDR должны быть закрыты до стабилизации.';
