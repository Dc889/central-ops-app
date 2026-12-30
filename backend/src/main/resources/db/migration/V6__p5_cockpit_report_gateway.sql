-- P5 运营大屏 / 自助报表 / API 网关扩展表。
-- 兼容 V1 已有 gw_app / gw_app_member / app_credential / user_token。

ALTER TABLE ops.gw_app
    ADD COLUMN IF NOT EXISTS app_code varchar(128),
    ADD COLUMN IF NOT EXISTS rate_limit integer NOT NULL DEFAULT 20,
    ADD COLUMN IF NOT EXISTS ip_allowlist jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS gw_app_app_code_uidx ON ops.gw_app (app_code) WHERE app_code IS NOT NULL AND deleted = false;

ALTER TABLE ops.app_credential
    ADD COLUMN IF NOT EXISTS kind varchar(32) NOT NULL DEFAULT 'APP',
    ADD COLUMN IF NOT EXISTS user_id varchar(64),
    ADD COLUMN IF NOT EXISTS secret_plain_once text,
    ADD COLUMN IF NOT EXISTS expire_at timestamptz(3),
    ADD COLUMN IF NOT EXISTS revoked_at timestamptz(3);

-- M09 可视化
CREATE TABLE IF NOT EXISTS ops.vis_datasource (
    source_id varchar(64) NOT NULL,
    conn_status varchar(32) NOT NULL DEFAULT 'UNTESTED',
    conn_error varchar(32),
    last_test_at timestamptz(3),
    cache_sec integer NOT NULL DEFAULT 30,
    file_table_id varchar(64),
    name varchar(128) NOT NULL,
    source_type varchar(32) NOT NULL,
    host varchar(128),
    port integer,
    database varchar(128),
    username varchar(128),
    secret text,
    url text,
    method varchar(128),
    headers jsonb,
    data_path varchar(128),
    logic_key varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (source_id),
    CHECK (conn_status IN ('UNTESTED', 'SUCCESS', 'FAILED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS vis_datasource_logic_key_uidx ON ops.vis_datasource (logic_key) WHERE deleted = false AND logic_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS ops.rpt_file_table (
    file_table_id varchar(64) NOT NULL,
    owner_kind varchar(32) NOT NULL,
    source_id varchar(64),
    physical_table varchar(128) NOT NULL,
    columns_json jsonb NOT NULL,
    row_count integer NOT NULL,
    filename varchar(256),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (file_table_id),
    UNIQUE (physical_table)
);

CREATE TABLE IF NOT EXISTS ops.vis_asset_blob (
    sha256 char(64) NOT NULL,
    storage_path varchar(512) NOT NULL,
    mime_type varchar(128) NOT NULL,
    width integer,
    height integer,
    size_bytes bigint NOT NULL,
    content bytea,
    orphan_since timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (sha256)
);

CREATE TABLE IF NOT EXISTS ops.vis_asset (
    asset_id varchar(64) NOT NULL,
    current_sha256 char(64) NOT NULL,
    name varchar(128) NOT NULL,
    category varchar(32),
    tags jsonb,
    history jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (asset_id)
);
CREATE INDEX IF NOT EXISTS vis_asset_category_idx ON ops.vis_asset (category);

CREATE TABLE IF NOT EXISTS ops.vis_asset_ref (
    owner_id varchar(64) NOT NULL,
    owner_type varchar(32) NOT NULL,
    asset_id varchar(64) NOT NULL,
    sha256 char(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (owner_type, owner_id, asset_id, sha256)
);

CREATE TABLE IF NOT EXISTS ops.vis_source_ref (
    component_id varchar(64) NOT NULL,
    owner_id varchar(64) NOT NULL,
    owner_type varchar(32) NOT NULL,
    source_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (owner_type, owner_id, component_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS vis_source_ref_component_uidx ON ops.vis_source_ref (component_id);

CREATE TABLE IF NOT EXISTS ops.vis_template (
    template_id varchar(64) NOT NULL,
    template_version integer NOT NULL DEFAULT 1,
    name varchar(128) NOT NULL,
    width integer,
    height integer,
    category varchar(32),
    cover jsonb,
    background jsonb,
    widgets jsonb,
    status varchar(32) NOT NULL DEFAULT 'DRAFT',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (template_id)
);

CREATE TABLE IF NOT EXISTS ops.vis_screen (
    screen_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    template_id varchar(64),
    source_template_version integer,
    snapshot jsonb NOT NULL,
    bindings jsonb NOT NULL DEFAULT '[]'::jsonb,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (screen_id),
    CHECK (status IN ('UNBOUND', 'READY', 'DISABLED'))
);
CREATE INDEX IF NOT EXISTS vis_screen_status_idx ON ops.vis_screen (status);

CREATE TABLE IF NOT EXISTS ops.vis_cockpit (
    cockpit_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    layout varchar(32) NOT NULL,
    interval_sec integer NOT NULL,
    transition varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cockpit_id)
);

CREATE TABLE IF NOT EXISTS ops.vis_cockpit_item (
    cockpit_id varchar(64) NOT NULL,
    seq integer NOT NULL,
    screen_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (cockpit_id, seq)
);

CREATE TABLE IF NOT EXISTS ops.vis_cockpit_grant (
    grant_id varchar(64) NOT NULL,
    cockpit_id varchar(64) NOT NULL,
    subject_type varchar(32) NOT NULL,
    subject_id varchar(64) NOT NULL,
    valid_to timestamptz(3),
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (grant_id),
    CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED'))
);
CREATE INDEX IF NOT EXISTS vis_cockpit_grant_cockpit_idx ON ops.vis_cockpit_grant (cockpit_id, status);
CREATE INDEX IF NOT EXISTS vis_cockpit_grant_subject_idx ON ops.vis_cockpit_grant (subject_type, subject_id);

CREATE TABLE IF NOT EXISTS ops.vis_cockpit_access (
    access_id varchar(64) NOT NULL,
    cockpit_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    result varchar(32) NOT NULL,
    accessed_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (access_id)
);
CREATE INDEX IF NOT EXISTS vis_cockpit_access_idx ON ops.vis_cockpit_access (cockpit_id, accessed_at);

CREATE TABLE IF NOT EXISTS ops.rpt_datasource (
    source_id varchar(64) NOT NULL,
    conn_status varchar(32) NOT NULL DEFAULT 'UNTESTED',
    conn_error varchar(32),
    last_test_at timestamptz(3),
    file_table_id varchar(64),
    source_type varchar(32) NOT NULL,
    conn_name varchar(128) NOT NULL,
    description text,
    host varchar(64),
    port integer,
    username varchar(128),
    password text,
    db_name varchar(128),
    driver varchar(128),
    jdbc_params jsonb,
    auth_mode varchar(32),
    enabled boolean NOT NULL DEFAULT true,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (source_id),
    CHECK (conn_status IN ('UNTESTED', 'SUCCESS', 'FAILED'))
);
CREATE UNIQUE INDEX IF NOT EXISTS rpt_datasource_conn_name_uidx ON ops.rpt_datasource (conn_name) WHERE deleted = false;

CREATE TABLE IF NOT EXISTS ops.rpt_folder (
    folder_id varchar(64) NOT NULL,
    parent_id varchar(64),
    name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (folder_id)
);

CREATE TABLE IF NOT EXISTS ops.rpt_dataset (
    dataset_id varchar(64) NOT NULL,
    source_id varchar(64) NOT NULL,
    folder_id varchar(64) NOT NULL,
    table_name varchar(128),
    query text,
    name varchar(128) NOT NULL,
    mode varchar(32) NOT NULL,
    filters jsonb,
    calc jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (dataset_id),
    CHECK (mode IN ('TABLE', 'SQL'))
);
CREATE INDEX IF NOT EXISTS rpt_dataset_source_idx ON ops.rpt_dataset (source_id);
CREATE INDEX IF NOT EXISTS rpt_dataset_updated_idx ON ops.rpt_dataset (updated_at);

CREATE TABLE IF NOT EXISTS ops.rpt_dataset_field (
    dataset_id varchar(64) NOT NULL,
    field_key varchar(128) NOT NULL,
    alias varchar(128),
    field_role varchar(32) NOT NULL,
    field_type varchar(32) NOT NULL,
    hidden boolean NOT NULL DEFAULT false,
    sort_no integer NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (dataset_id, field_key),
    CHECK (field_role IN ('DIM', 'MEASURE'))
);

CREATE TABLE IF NOT EXISTS ops.stat_snapshot (
    recon_id varchar(64) NOT NULL,
    stat_cutoff timestamptz(3) NOT NULL,
    range_start timestamptz(3) NOT NULL,
    onsite_count integer NOT NULL,
    active_alert_count integer NOT NULL,
    satisfaction numeric(18,4),
    detail_ids jsonb NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (recon_id)
);

-- M10 网关扩展
CREATE TABLE IF NOT EXISTS ops.gw_component (
    component_id varchar(64) NOT NULL,
    component_name varchar(128) NOT NULL,
    upstream_url varchar(512) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (component_id)
);

CREATE TABLE IF NOT EXISTS ops.gw_api (
    api_id varchar(64) NOT NULL,
    component_id varchar(64) NOT NULL,
    api_name varchar(128) NOT NULL,
    method varchar(32) NOT NULL,
    path varchar(512) NOT NULL,
    biz_param varchar(64),
    owner_biz_id varchar(64),
    perm_level varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (api_id),
    UNIQUE (method, path),
    CHECK (perm_level IN ('PUBLIC', 'APPLY', 'HIGH'))
);
CREATE INDEX IF NOT EXISTS gw_api_component_idx ON ops.gw_api (component_id);
CREATE INDEX IF NOT EXISTS gw_api_path_idx ON ops.gw_api (path);

CREATE TABLE IF NOT EXISTS ops.gw_perm_request (
    request_no varchar(64) NOT NULL,
    app_id varchar(64) NOT NULL,
    applicant_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    subject_type varchar(32) NOT NULL,
    reason text NOT NULL,
    valid_from timestamptz(3),
    expire_days integer,
    expect_qps integer,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (request_no),
    CHECK (status IN ('PENDING', 'APPROVED', 'PARTIAL', 'REJECTED', 'WITHDRAWN'))
);
CREATE INDEX IF NOT EXISTS gw_perm_request_status_idx ON ops.gw_perm_request (status, created_at);
CREATE INDEX IF NOT EXISTS gw_perm_request_applicant_idx ON ops.gw_perm_request (applicant_id);

CREATE TABLE IF NOT EXISTS ops.gw_perm_request_item (
    request_no varchar(64) NOT NULL,
    api_id varchar(64) NOT NULL,
    subject_key varchar(128) NOT NULL,
    biz_scope jsonb NOT NULL,
    allowed_methods jsonb NOT NULL,
    status varchar(32) NOT NULL,
    comment varchar(512),
    approver_id varchar(64),
    decided_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (request_no, api_id),
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'))
);

CREATE TABLE IF NOT EXISTS ops.gw_grant (
    grant_id varchar(64) NOT NULL,
    subject_type varchar(32) NOT NULL,
    subject_key varchar(128) NOT NULL,
    app_id varchar(64) NOT NULL,
    user_id varchar(64),
    api_id varchar(64) NOT NULL,
    biz_scope jsonb NOT NULL,
    allowed_methods jsonb NOT NULL,
    valid_from timestamptz(3) NOT NULL,
    valid_to timestamptz(3) NOT NULL,
    granted_level varchar(32) NOT NULL,
    status varchar(32) NOT NULL,
    revoke_reason varchar(32),
    request_no varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (grant_id),
    CHECK (status IN ('SCHEDULED', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED')),
    CHECK (valid_from < valid_to)
);
CREATE INDEX IF NOT EXISTS gw_grant_subject_idx ON ops.gw_grant (subject_key, api_id);
CREATE INDEX IF NOT EXISTS gw_grant_status_from_idx ON ops.gw_grant (status, valid_from);
CREATE INDEX IF NOT EXISTS gw_grant_status_to_idx ON ops.gw_grant (status, valid_to);

CREATE TABLE IF NOT EXISTS ops.gw_access_log (
    request_id varchar(64) NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    ingest_time timestamptz(3) NOT NULL,
    component_id varchar(64),
    api_id varchar(64),
    app_id varchar(64),
    user_id varchar(64),
    path varchar(512) NOT NULL,
    method varchar(32) NOT NULL,
    status integer NOT NULL,
    deny_reason varchar(64),
    cred_mode varchar(32),
    grant_id varchar(64),
    latency_ms integer NOT NULL,
    test_batch_id varchar(64),
    params_masked jsonb,
    client_ip varchar(64),
    registered boolean NOT NULL DEFAULT true,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (request_id)
);
CREATE INDEX IF NOT EXISTS gw_access_log_occurred_idx ON ops.gw_access_log (occurred_at);
CREATE INDEX IF NOT EXISTS gw_access_log_app_idx ON ops.gw_access_log (app_id, occurred_at);
CREATE INDEX IF NOT EXISTS gw_access_log_api_idx ON ops.gw_access_log (api_id, occurred_at);
CREATE INDEX IF NOT EXISTS gw_access_log_batch_idx ON ops.gw_access_log (test_batch_id);

CREATE TABLE IF NOT EXISTS ops.gw_stat_minute (
    path varchar(512) NOT NULL,
    app_id varchar(64) NOT NULL,
    component_id varchar(64) NOT NULL,
    minute_at timestamptz(3) NOT NULL,
    total bigint NOT NULL,
    client_errors bigint NOT NULL,
    server_errors bigint NOT NULL,
    latency_sum bigint NOT NULL,
    latency_hist jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (minute_at, component_id, app_id, path)
);

CREATE TABLE IF NOT EXISTS ops.gw_rate_bucket (
    sec_at timestamptz(3) NOT NULL,
    app_id varchar(64) NOT NULL,
    cnt integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL DEFAULT 1,
    PRIMARY KEY (app_id, sec_at)
);

CREATE TABLE IF NOT EXISTS ops.gw_debug_cred (
    cred_digest char(64) NOT NULL,
    app_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    api_id varchar(64) NOT NULL,
    mode varchar(64) NOT NULL,
    expire_at timestamptz(3) NOT NULL,
    used_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cred_digest),
    CHECK (mode IN ('APP', 'USER'))
);
CREATE INDEX IF NOT EXISTS gw_debug_cred_expire_idx ON ops.gw_debug_cred (expire_at);
