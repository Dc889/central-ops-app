-- P4 日志治理（M04）与 AI 运维助手（M05）。
-- 日志正文演示期落 PostgreSQL ops.log_event，检索/仪表盘不依赖 Elasticsearch。

ALTER TABLE ops.app_credential
    ADD COLUMN IF NOT EXISTS secret_masked varchar(64);

CREATE TABLE ops.log_clean_rule (
    clean_rule_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL DEFAULT 'DRAFT',
    order_no integer NOT NULL DEFAULT 100,
    cmdb_enrich boolean NOT NULL DEFAULT true,
    sample_ok boolean NOT NULL DEFAULT false,
    rule_name varchar(128) NOT NULL,
    log_type varchar(32) NOT NULL,
    parser varchar(32) NOT NULL,
    sample text NOT NULL,
    delimiter varchar(64),
    columns jsonb,
    pattern text,
    field_map jsonb NOT NULL,
    time_format varchar(64) NOT NULL,
    transforms jsonb,
    builtin boolean NOT NULL DEFAULT false,
    hour_count integer NOT NULL DEFAULT 0,
    success_rate numeric(8,4),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (clean_rule_id),
    CHECK (status IN ('DRAFT', 'ENABLED', 'DISABLED')),
    CHECK (parser IN ('JSON', 'DELIMITER', 'REGEX'))
);
CREATE UNIQUE INDEX ON ops.log_clean_rule (rule_name) WHERE deleted = false;
CREATE INDEX ON ops.log_clean_rule (log_type, status, order_no) WHERE deleted = false;

CREATE TABLE ops.log_parse_failure (
    failure_id varchar(64) NOT NULL,
    log_id varchar(64),
    log_type varchar(32) NOT NULL,
    source_addr varchar(64),
    clean_rule_id varchar(64),
    attempts_json jsonb NOT NULL,
    reason varchar(32) NOT NULL,
    masked_content text NOT NULL,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (failure_id),
    CHECK (status IN ('PENDING', 'REPROCESSED', 'IGNORED'))
);
CREATE INDEX ON ops.log_parse_failure (status, created_at) WHERE deleted = false;

CREATE TABLE ops.log_quarantine (
    quarantine_id varchar(64) NOT NULL,
    received_at timestamptz(3) NOT NULL,
    source_addr varchar(64),
    log_type varchar(32),
    size_bytes integer NOT NULL,
    sha256 char(64) NOT NULL,
    reason varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (quarantine_id)
);
CREATE INDEX ON ops.log_quarantine (received_at);

CREATE TABLE ops.log_mask_rule (
    mask_no varchar(64) NOT NULL,
    mask_version integer NOT NULL DEFAULT 1,
    log_type jsonb NOT NULL,
    priority integer NOT NULL DEFAULT 100,
    mask_name varchar(128) NOT NULL,
    mask_mode varchar(64),
    mask_field varchar(64),
    algorithm varchar(32) NOT NULL,
    algo_params jsonb,
    timing varchar(64),
    roles jsonb,
    groups jsonb,
    biz_ids jsonb,
    status varchar(32) NOT NULL,
    remark text,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (mask_no),
    CHECK (status IN ('ACTIVE', 'INACTIVE')),
    CHECK (algorithm IN ('MASK', 'REPLACE', 'HASH', 'TRUNCATE', 'NULLIFY'))
);
CREATE UNIQUE INDEX ON ops.log_mask_rule (mask_name) WHERE deleted = false;
CREATE INDEX ON ops.log_mask_rule (timing, status) WHERE deleted = false;

CREATE TABLE ops.log_mask_ruleset (
    mask_set_ver integer NOT NULL,
    rules_json jsonb NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (mask_set_ver)
);

CREATE TABLE ops.log_plain_access (
    access_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    session_id varchar(64) NOT NULL DEFAULT '',
    log_id varchar(64) NOT NULL,
    reason varchar(512) NOT NULL,
    granted_at timestamptz(3) NOT NULL,
    expire_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (access_id)
);
CREATE INDEX ON ops.log_plain_access (user_id, granted_at);

CREATE TABLE ops.log_cluster (
    cluster_id varchar(64) NOT NULL,
    is_public boolean NOT NULL DEFAULT false,
    is_default boolean NOT NULL DEFAULT false,
    conn_status varchar(32) NOT NULL DEFAULT 'NORMAL',
    last_test_at timestamptz(3),
    cluster_name varchar(128),
    db_type varchar(32) NOT NULL DEFAULT 'ELASTICSEARCH',
    allowed_biz jsonb,
    endpoints jsonb NOT NULL DEFAULT '[]'::jsonb,
    protocol varchar(32) NOT NULL DEFAULT 'HTTP',
    auth text,
    status varchar(32) NOT NULL DEFAULT 'NORMAL',
    scope varchar(32) NOT NULL DEFAULT 'PUBLIC',
    endpoint varchar(512),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cluster_id)
);
CREATE UNIQUE INDEX ON ops.log_cluster ((true)) WHERE is_default = true AND deleted = false;

CREATE TABLE ops.log_route (
    route_id varchar(64) NOT NULL,
    route_name varchar(128),
    biz_id varchar(64),
    log_type varchar(32),
    cluster_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (route_id),
    CHECK (status IN ('ENABLED', 'DISABLED'))
);

CREATE TABLE ops.log_tier_rule (
    tier_no varchar(64) NOT NULL,
    rule_name varchar(128),
    cluster_id varchar(64),
    biz_id varchar(64),
    tier_trigger varchar(32) NOT NULL DEFAULT 'DAYS',
    tier_days jsonb,
    capacity_gb integer,
    log_type varchar(64),
    tier_name varchar(128),
    tier_policy varchar(32) NOT NULL DEFAULT 'HOT_WARM_COLD',
    storage_media varchar(32) NOT NULL DEFAULT 'SSD',
    hot_days integer,
    warm_days integer,
    cold_days integer,
    min_hot_days integer,
    status varchar(32),
    remark text,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (tier_no)
);

CREATE TABLE ops.log_archive_rule (
    archive_no varchar(64) NOT NULL,
    rule_name varchar(128),
    cluster_id varchar(64),
    biz_id varchar(64),
    archive_location varchar(512) NOT NULL DEFAULT '/archive',
    log_type varchar(64),
    status varchar(32),
    archive_name varchar(128),
    archive_days integer NOT NULL DEFAULT 30,
    archive_after_days integer,
    archive_cycle varchar(32) NOT NULL DEFAULT 'MONTHLY',
    retention_days integer NOT NULL DEFAULT 180,
    retain_days integer,
    schedule varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (archive_no)
);

CREATE TABLE ops.log_storage_job (
    job_id varchar(64) NOT NULL,
    cluster_id varchar(64) NOT NULL DEFAULT 'LC000001',
    job_kind varchar(32) NOT NULL DEFAULT 'TIER',
    job_type varchar(32),
    rule_no integer NOT NULL DEFAULT 0,
    rule_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    target varchar(512),
    checksum char(64),
    processed_count bigint NOT NULL DEFAULT 0,
    processed integer,
    duration_ms integer,
    result varchar(32),
    attempts integer NOT NULL DEFAULT 0,
    status varchar(32) NOT NULL,
    started_at timestamptz(3),
    finished_at timestamptz(3),
    error_msg text,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (job_id)
);

CREATE TABLE ops.log_store_failure (
    store_fail_id varchar(64) NOT NULL,
    log_id varchar(64) NOT NULL,
    log_type varchar(32),
    reason varchar(32) NOT NULL,
    route_id varchar(64),
    cluster_id varchar(64),
    index_name varchar(128),
    doc_json jsonb,
    attempts integer NOT NULL DEFAULT 0,
    retry_count integer NOT NULL DEFAULT 0,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (store_fail_id),
    CHECK (status IN ('PENDING', 'RETRIED', 'IGNORED'))
);
CREATE UNIQUE INDEX ON ops.log_store_failure (log_id) WHERE deleted = false;

CREATE TABLE ops.log_event (
    log_id varchar(64) NOT NULL,
    log_type varchar(32) NOT NULL,
    log_time timestamptz(3),
    level varchar(32),
    account varchar(128),
    account_plain varchar(128),
    src_ip varchar(64),
    dst_ip varchar(64),
    mobile varchar(64),
    mobile_plain varchar(64),
    action varchar(128),
    result varchar(128),
    content text,
    content_plain text,
    extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
    ci_id varchar(64),
    host_name varchar(128),
    biz_id varchar(64),
    clean_rule_id varchar(64),
    parse_status varchar(32) NOT NULL DEFAULT 'PARSED',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (log_id)
);
CREATE INDEX ON ops.log_event (log_type, log_time) WHERE deleted = false;
CREATE INDEX ON ops.log_event (account_plain) WHERE deleted = false;
CREATE INDEX ON ops.log_event (level) WHERE deleted = false;

CREATE TABLE ops.log_monitor_rule (
    mon_no varchar(64) NOT NULL,
    silence_min integer NOT NULL DEFAULT 10,
    mon_name varchar(128) NOT NULL,
    log_type varchar(32) NOT NULL,
    condition jsonb NOT NULL,
    trigger_mode varchar(32) NOT NULL,
    aggregate varchar(32),
    agg_field varchar(64),
    operator varchar(32),
    threshold numeric(18,4),
    window_sec integer,
    group_by jsonb,
    level varchar(32) NOT NULL,
    status varchar(32) NOT NULL,
    remark text,
    notify_to jsonb,
    hits_24h integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (mon_no),
    CHECK (status IN ('ENABLED', 'DISABLED')),
    CHECK (trigger_mode IN ('KEYWORD', 'METRIC'))
);
CREATE UNIQUE INDEX ON ops.log_monitor_rule (mon_name) WHERE deleted = false;

CREATE TABLE ops.log_alert (
    alert_id varchar(64) NOT NULL,
    source varchar(32) NOT NULL DEFAULT 'LOG',
    rule_id varchar(64) NOT NULL,
    rule_name varchar(128),
    object_key varchar(128),
    group_key varchar(512),
    ci_id varchar(64),
    host_name varchar(128),
    biz_id varchar(64),
    title varchar(256),
    level varchar(32) NOT NULL,
    owner_name varchar(128),
    recover_status varchar(32) NOT NULL DEFAULT 'FIRING',
    handle_status varchar(32) NOT NULL DEFAULT 'OPEN',
    repeat_count integer NOT NULL DEFAULT 1,
    occurred_at timestamptz(3),
    last_seen_at timestamptz(3),
    log_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (alert_id)
);
CREATE INDEX ON ops.log_alert (rule_id, group_key) WHERE deleted = false;

CREATE TABLE ops.log_dashboard (
    dashboard_id varchar(64) NOT NULL,
    owner_user_id varchar(64) NOT NULL,
    dashboard_name varchar(128) NOT NULL,
    shared boolean NOT NULL DEFAULT false,
    panels jsonb NOT NULL DEFAULT '[]'::jsonb,
    share_scope varchar(32) NOT NULL DEFAULT 'PRIVATE',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (dashboard_id)
);

CREATE TABLE ops.log_cluster_rule (
    cluster_rule_id varchar(64) NOT NULL,
    rule_name varchar(128) NOT NULL,
    log_type varchar(128),
    algorithm varchar(32) NOT NULL,
    similarity numeric(18,4),
    min_samples integer,
    max_samples integer,
    k integer,
    status varchar(32) NOT NULL DEFAULT 'ENABLED',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cluster_rule_id)
);

CREATE TABLE ops.log_cluster_run (
    cluster_run_id varchar(64) NOT NULL,
    cluster_rule_id varchar(64) NOT NULL,
    parent_run_id varchar(64),
    user_id varchar(64) NOT NULL,
    params_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    summary jsonb,
    groups_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    saved boolean NOT NULL DEFAULT false,
    status varchar(32) NOT NULL,
    error_code varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cluster_run_id)
);

CREATE TABLE ops.llm_model (
    model_id varchar(64) NOT NULL,
    model_name varchar(128) NOT NULL,
    deploy_mode varchar(32) NOT NULL,
    space_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
    user_scope jsonb NOT NULL DEFAULT '{}'::jsonb,
    model_type varchar(32) NOT NULL,
    adapter varchar(32) NOT NULL,
    adapter_params jsonb,
    model_params jsonb,
    max_data_level varchar(32) NOT NULL,
    meter_mode varchar(32),
    meter_ref jsonb,
    standby_model_id varchar(64),
    api_secret_masked varchar(64) DEFAULT '******',
    status varchar(32) NOT NULL DEFAULT 'UNAVAILABLE',
    avg_latency_ms integer,
    today_calls integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (model_id),
    CHECK (status IN ('AVAILABLE', 'UNAVAILABLE', 'DISABLED')),
    CHECK (deploy_mode IN ('HOSTED', 'PRIVATE')),
    CHECK (model_type IN ('CHAT', 'EMBED', 'RERANK'))
);
CREATE UNIQUE INDEX ON ops.llm_model (model_name) WHERE deleted = false;

CREATE TABLE ops.llm_grant (
    grant_id varchar(64) NOT NULL,
    subject_type varchar(32) NOT NULL,
    app_id varchar(64) NOT NULL,
    user_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    auth_mode varchar(32),
    match_mode varchar(32) NOT NULL,
    model_ids jsonb,
    model_pattern varchar(256),
    expire_at timestamptz(3) NOT NULL,
    status varchar(32) NOT NULL,
    matched_count integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (grant_id),
    CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    CHECK (subject_type IN ('APP', 'APP_USER')),
    CHECK (match_mode IN ('LIST', 'REGEX'))
);

CREATE TABLE ops.llm_rate_policy (
    policy_id varchar(64) NOT NULL,
    policy_name varchar(128) NOT NULL,
    app_id varchar(64),
    dimension varchar(32) NOT NULL,
    limit_value numeric(18,4) NOT NULL,
    quota jsonb,
    action varchar(32) NOT NULL DEFAULT 'REJECT',
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id)
);

CREATE TABLE ops.kb_base (
    kb_id varchar(64) NOT NULL,
    kb_name varchar(128) NOT NULL,
    description text,
    process_mode varchar(32) NOT NULL DEFAULT 'HEADING',
    chunk_size integer NOT NULL DEFAULT 500,
    overlap integer NOT NULL DEFAULT 50,
    visibility jsonb NOT NULL DEFAULT '{}'::jsonb,
    embed_model varchar(64),
    app_id varchar(64),
    data_level varchar(32) NOT NULL DEFAULT 'INTERNAL',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (kb_id)
);
CREATE UNIQUE INDEX ON ops.kb_base (kb_name) WHERE deleted = false;

CREATE TABLE ops.kb_doc (
    doc_id varchar(64) NOT NULL,
    kb_id varchar(64) NOT NULL,
    title varchar(256) NOT NULL,
    status varchar(32) NOT NULL,
    chunk_count integer NOT NULL DEFAULT 0,
    data_level varchar(32) NOT NULL DEFAULT 'INTERNAL',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (doc_id)
);
CREATE INDEX ON ops.kb_doc (kb_id, status) WHERE deleted = false;

CREATE TABLE ops.kb_chunk (
    chunk_id varchar(64) NOT NULL,
    doc_id varchar(64) NOT NULL,
    kb_id varchar(64) NOT NULL,
    seq integer NOT NULL,
    content text NOT NULL,
    source varchar(256),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (chunk_id)
);
CREATE INDEX ON ops.kb_chunk (doc_id) WHERE deleted = false;
CREATE INDEX ON ops.kb_chunk (kb_id) WHERE deleted = false;

CREATE TABLE ops.agent_plugin (
    plugin_key varchar(64) NOT NULL,
    plugin_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (plugin_key)
);

CREATE TABLE ops.agent_plugin_version (
    plugin_key varchar(64) NOT NULL,
    plugin_version varchar(32) NOT NULL,
    status varchar(32) NOT NULL,
    source_files text,
    dev_mode varchar(32),
    app_id varchar(64),
    model_id varchar(64),
    kb_ids jsonb,
    tool_ids jsonb,
    debugged boolean NOT NULL DEFAULT false,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (plugin_key, plugin_version),
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'OFFLINE'))
);

CREATE TABLE ops.agent_run (
    run_id varchar(64) NOT NULL,
    plugin_key varchar(64) NOT NULL,
    plugin_version varchar(32) NOT NULL,
    app_id varchar(64),
    user_id varchar(64) NOT NULL,
    alert_id varchar(64),
    model_id varchar(64),
    chunk_ids jsonb,
    trace jsonb,
    conclusion jsonb,
    latency_ms integer,
    status varchar(32) NOT NULL,
    error_code varchar(64),
    mode varchar(32),
    feedback jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (run_id)
);
CREATE INDEX ON ops.agent_run (plugin_key, plugin_version) WHERE deleted = false;
