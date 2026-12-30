-- P2 算力监控（M06）与告警治理（M07）表结构，及告警转单所需最小工单表。

CREATE TABLE ops.mon_object_model (
    obj_model varchar(32) NOT NULL,
    model_name varchar(128) NOT NULL,
    cmdb_model varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (obj_model),
    CHECK (obj_model IN ('HOST', 'CARD'))
);

CREATE TABLE ops.mon_metric (
    metric_code varchar(64) NOT NULL,
    obj_model varchar(32) NOT NULL,
    metric_name varchar(128) NOT NULL,
    category varchar(32) NOT NULL,
    value_type varchar(32) NOT NULL,
    unit varchar(32),
    value_range jsonb,
    dimensions jsonb,
    default_threshold numeric(18,4),
    description text,
    builtin boolean NOT NULL DEFAULT false,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (metric_code),
    CHECK (category IN ('HOST', 'HARDWARE', 'CARD')),
    CHECK (value_type IN ('NUMBER', 'STATE')),
    CHECK (obj_model IN ('HOST', 'CARD'))
);
CREATE UNIQUE INDEX ON ops.mon_metric (metric_name) WHERE deleted = false;
CREATE INDEX ON ops.mon_metric (category);

CREATE TABLE ops.mon_plugin (
    plugin_id varchar(64) NOT NULL,
    plugin_name varchar(128) NOT NULL,
    plugin_type varchar(32) NOT NULL,
    remark text,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (plugin_id),
    CHECK (plugin_type IN ('AGENT', 'EXPORTER', 'SNMP', 'BMC', 'SCRIPT'))
);
CREATE UNIQUE INDEX ON ops.mon_plugin (plugin_name) WHERE deleted = false;

CREATE TABLE ops.mon_plugin_release (
    plugin_id varchar(64) NOT NULL,
    plugin_version varchar(64) NOT NULL,
    package_file_id varchar(64),
    package_sha256 char(64),
    deploy_status varchar(32) NOT NULL,
    device_models jsonb NOT NULL,
    params_schema jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (plugin_id, plugin_version),
    CHECK (deploy_status IN ('UNDEPLOYED', 'DEPLOYED', 'DEPLOY_ERROR', 'DISABLED'))
);

CREATE TABLE ops.mon_plugin_metric (
    plugin_id varchar(64) NOT NULL,
    plugin_version varchar(64) NOT NULL,
    raw_metric varchar(128) NOT NULL,
    metric_code varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (plugin_id, plugin_version, raw_metric)
);
CREATE INDEX ON ops.mon_plugin_metric (metric_code);

CREATE TABLE ops.mon_task (
    task_id varchar(64) NOT NULL,
    plugin_id varchar(64) NOT NULL,
    plugin_version varchar(64) NOT NULL,
    deploy_status varchar(32) NOT NULL DEFAULT 'NOT_DISPATCHED',
    dispatched_at timestamptz(3),
    task_name varchar(128) NOT NULL,
    obj_model varchar(32) NOT NULL,
    targets jsonb NOT NULL,
    interval_sec integer NOT NULL,
    params jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (task_id),
    CHECK (deploy_status IN ('NOT_DISPATCHED', 'DISPATCHING', 'SUCCESS', 'PARTIAL', 'FAILED', 'STOPPED')),
    CHECK (obj_model IN ('HOST', 'CARD'))
);
CREATE UNIQUE INDEX ON ops.mon_task (task_name) WHERE deleted = false;

CREATE TABLE ops.mon_task_target (
    task_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    dispatch_batch integer NOT NULL DEFAULT 0,
    status varchar(32) NOT NULL,
    fail_reason varchar(512),
    dispatched_at timestamptz(3),
    success_at timestamptz(3),
    last_report_at timestamptz(3),
    interrupted_at timestamptz(3),
    collect_state varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (task_id, ci_id),
    CHECK (status IN ('PENDING', 'DISPATCHING', 'SUCCESS', 'FAILED', 'STOPPED')),
    CHECK (collect_state IS NULL OR collect_state IN ('NORMAL', 'INTERRUPTED', 'STOPPED'))
);
CREATE INDEX ON ops.mon_task_target (ci_id);
CREATE INDEX ON ops.mon_task_target (collect_state);

CREATE TABLE ops.mon_dispatch_ack (
    ack_id varchar(64) NOT NULL,
    task_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    dispatch_batch integer NOT NULL,
    result varchar(32) NOT NULL,
    fail_reason varchar(512),
    accepted boolean NOT NULL,
    received_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ack_id)
);
CREATE INDEX ON ops.mon_dispatch_ack (task_id, ci_id, dispatch_batch);

CREATE TABLE ops.metric_point (
    collected_at timestamptz(3) NOT NULL,
    metric_code varchar(64) NOT NULL,
    card_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    task_id varchar(64) NOT NULL,
    dispatch_batch integer NOT NULL,
    plugin_id varchar(64) NOT NULL,
    plugin_version varchar(64) NOT NULL,
    slot_no integer,
    value double precision,
    quality varchar(32) NOT NULL,
    received_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (task_id, dispatch_batch, ci_id, card_id, metric_code, collected_at),
    CHECK (quality IN ('GOOD', 'BAD'))
);
CREATE INDEX ON ops.metric_point (ci_id, metric_code, collected_at);

CREATE TABLE ops.mon_policy (
    policy_id varchar(64) NOT NULL,
    space_id varchar(64) NOT NULL,
    policy_version integer NOT NULL DEFAULT 1,
    metric_code varchar(64),
    policy_name varchar(128) NOT NULL,
    policy_type varchar(32) NOT NULL,
    task_ids jsonb NOT NULL,
    obj_model varchar(32) NOT NULL,
    targets jsonb NOT NULL,
    recover_cond jsonb,
    active_time jsonb,
    notify jsonb,
    status varchar(32) NOT NULL DEFAULT 'ENABLED',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id),
    CHECK (policy_type IN ('THRESHOLD', 'STATE', 'NODATA')),
    CHECK (status IN ('ENABLED', 'DISABLED')),
    CHECK (obj_model IN ('HOST', 'CARD'))
);
CREATE UNIQUE INDEX ON ops.mon_policy (policy_name) WHERE deleted = false;
CREATE INDEX ON ops.mon_policy (space_id, status);

CREATE TABLE ops.mon_policy_rule (
    policy_id varchar(64) NOT NULL,
    level varchar(32) NOT NULL,
    operator varchar(32) NOT NULL,
    threshold numeric(18,4) NOT NULL,
    consecutive integer NOT NULL DEFAULT 3,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id, level),
    CHECK (level IN ('CRITICAL', 'MAJOR', 'MINOR', 'INFO'))
);

CREATE TABLE ops.mon_policy_release (
    policy_id varchar(64) NOT NULL,
    policy_version integer NOT NULL,
    config_json jsonb NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id, policy_version)
);

CREATE TABLE ops.mon_policy_source (
    policy_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    task_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id, ci_id)
);
CREATE INDEX ON ops.mon_policy_source (task_id, ci_id);

CREATE TABLE ops.mon_policy_counter (
    policy_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    card_id varchar(64) NOT NULL,
    policy_version integer NOT NULL,
    last_bucket bigint,
    hit_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
    recover_count integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (policy_id, ci_id, card_id)
);

CREATE TABLE ops.ticket (
    ticket_no varchar(64) NOT NULL,
    title varchar(512) NOT NULL,
    ticket_type varchar(32) NOT NULL DEFAULT 'INCIDENT',
    status varchar(32) NOT NULL DEFAULT 'PROCESSING',
    assignee_id varchar(64),
    source_alert_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ticket_no)
);

CREATE TABLE ops.alert_event (
    alert_id varchar(64) NOT NULL,
    source varchar(32) NOT NULL,
    rule_id varchar(64) NOT NULL,
    object_key varchar(128) NOT NULL,
    card_id varchar(64),
    group_key varchar(512),
    metric_code varchar(64),
    dedup_key varchar(128) NOT NULL,
    ci_id varchar(64),
    biz_id varchar(64),
    cluster_id varchar(64),
    module_id varchar(64),
    title varchar(512) NOT NULL,
    level varchar(32) NOT NULL,
    last_value double precision,
    enrich_attrs jsonb,
    owner_user_id varchar(64),
    claimant_id varchar(64),
    handle_mode varchar(32),
    parent_alert_id varchar(64),
    recover_status varchar(32) NOT NULL,
    handle_status varchar(32) NOT NULL,
    shielded boolean NOT NULL DEFAULT false,
    initial_shielded boolean NOT NULL DEFAULT false,
    repeat_count integer NOT NULL DEFAULT 0,
    recur_count integer NOT NULL DEFAULT 0,
    occurred_at timestamptz(3) NOT NULL,
    last_seen_at timestamptz(3) NOT NULL,
    recovered_at timestamptz(3),
    closed_at timestamptz(3),
    close_reason varchar(32),
    ticket_no varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (alert_id),
    CHECK (recover_status IN ('FIRING', 'RECOVERED')),
    CHECK (handle_status IN ('UNCLAIMED', 'CLAIMED', 'HANDLING', 'CLOSED')),
    CHECK (level IN ('CRITICAL', 'MAJOR', 'MINOR', 'INFO'))
);
CREATE UNIQUE INDEX ON ops.alert_event (dedup_key) WHERE handle_status <> 'CLOSED' AND deleted = false;
CREATE INDEX ON ops.alert_event (handle_status, recover_status, shielded);
CREATE INDEX ON ops.alert_event (owner_user_id);
CREATE INDEX ON ops.alert_event (claimant_id);
CREATE INDEX ON ops.alert_event (ci_id, occurred_at);
CREATE INDEX ON ops.alert_event (biz_id, occurred_at);

CREATE TABLE ops.alert_raw (
    raw_id varchar(64) NOT NULL,
    source varchar(32) NOT NULL,
    ingest_key varchar(512) NOT NULL,
    req_digest char(64) NOT NULL,
    rule_id varchar(64) NOT NULL,
    policy_version integer,
    object_type varchar(32) NOT NULL,
    ci_id varchar(64),
    card_id varchar(64),
    group_key varchar(512),
    raw_host varchar(512),
    raw_content text,
    metric_code varchar(64) NOT NULL,
    value double precision,
    threshold double precision,
    level varchar(32) NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    received_at timestamptz(3) NOT NULL,
    alert_id varchar(64),
    outcome varchar(32),
    extra jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (raw_id),
    UNIQUE (source, ingest_key)
);
CREATE INDEX ON ops.alert_raw (received_at);
CREATE INDEX ON ops.alert_raw (alert_id);

CREATE TABLE ops.net_ingest_req (
    ingest_key varchar(512) NOT NULL,
    ci_id varchar(64) NOT NULL,
    op varchar(32) NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    req_digest char(64) NOT NULL,
    alert_id varchar(64),
    outcome varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ingest_key)
);
CREATE INDEX ON ops.net_ingest_req (ci_id, occurred_at);

CREATE TABLE ops.alert_action (
    action_id varchar(64) NOT NULL,
    alert_id varchar(64) NOT NULL,
    action varchar(32) NOT NULL,
    operator_id varchar(64) NOT NULL,
    detail jsonb,
    occurred_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (action_id)
);
CREATE INDEX ON ops.alert_action (alert_id, occurred_at);
CREATE INDEX ON ops.alert_action (operator_id, occurred_at);

CREATE TABLE ops.alert_ticket_rel (
    alert_id varchar(64) NOT NULL,
    ticket_no varchar(64) NOT NULL,
    active boolean NOT NULL DEFAULT true,
    linked_at timestamptz(3) NOT NULL,
    unlink_reason varchar(128),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (alert_id, ticket_no)
);
CREATE UNIQUE INDEX ON ops.alert_ticket_rel (ticket_no);
CREATE UNIQUE INDEX ON ops.alert_ticket_rel (alert_id) WHERE active = true AND deleted = false;

CREATE TABLE ops.alert_analysis (
    alert_analysis_id varchar(64) NOT NULL,
    alert_id varchar(64) NOT NULL,
    cause_category varchar(128),
    conclusion text NOT NULL,
    confirmed_by varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (alert_analysis_id)
);
CREATE INDEX ON ops.alert_analysis (alert_id);

CREATE TABLE ops.alert_shield_rule (
    rule_id varchar(64) NOT NULL,
    on_expire varchar(32) NOT NULL DEFAULT 'RELEASE',
    status varchar(32) NOT NULL,
    name varchar(128) NOT NULL,
    shield_type varchar(32) NOT NULL,
    targets jsonb NOT NULL,
    match jsonb,
    time_range jsonb,
    upstream jsonb,
    max_duration_min integer,
    downstream_match jsonb,
    reason jsonb NOT NULL,
    change_ref varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (rule_id),
    CHECK (shield_type IN ('TIME', 'DEPENDENCY')),
    CHECK (status IN ('SCHEDULED', 'ACTIVE', 'ENDED', 'DISABLED')),
    CHECK (on_expire IN ('RELEASE', 'IGNORE'))
);
CREATE UNIQUE INDEX ON ops.alert_shield_rule (name) WHERE deleted = false;
CREATE INDEX ON ops.alert_shield_rule (status);

CREATE TABLE ops.alert_shield_hit (
    hit_id varchar(64) NOT NULL,
    alert_id varchar(64) NOT NULL,
    rule_id varchar(64) NOT NULL,
    parent_alert_id varchar(64),
    on_expire varchar(32) NOT NULL,
    start_at timestamptz(3) NOT NULL,
    plan_end_at timestamptz(3),
    end_at timestamptz(3),
    end_reason varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (hit_id),
    UNIQUE (alert_id, rule_id)
);
CREATE INDEX ON ops.alert_shield_hit (rule_id, end_at);

CREATE TABLE ops.alert_enrich_rule (
    rule_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    name varchar(128) NOT NULL,
    match jsonb,
    extract_rules jsonb,
    cmdb_model varchar(64),
    match_key jsonb,
    fill_fields jsonb,
    replace_rules jsonb,
    order_no integer NOT NULL,
    overwrite varchar(32),
    on_miss varchar(32),
    hits_24h integer NOT NULL DEFAULT 0,
    match_rate numeric(8,4),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (rule_id),
    CHECK (status IN ('ENABLED', 'DISABLED'))
);
CREATE UNIQUE INDEX ON ops.alert_enrich_rule (name) WHERE deleted = false;
CREATE INDEX ON ops.alert_enrich_rule (status, order_no);

CREATE TABLE ops.ingest_credential (
    cred_id varchar(64) NOT NULL,
    cred_name varchar(128) NOT NULL,
    token_hash varchar(128) NOT NULL,
    status varchar(32) NOT NULL DEFAULT 'ACTIVE',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cred_id),
    UNIQUE (token_hash),
    CHECK (status IN ('ACTIVE', 'DISABLED'))
);

ALTER TABLE ops.mon_metric ADD FOREIGN KEY (obj_model) REFERENCES ops.mon_object_model ON DELETE RESTRICT;
ALTER TABLE ops.mon_plugin_release ADD FOREIGN KEY (plugin_id) REFERENCES ops.mon_plugin ON DELETE CASCADE;
ALTER TABLE ops.mon_plugin_metric ADD FOREIGN KEY (plugin_id, plugin_version) REFERENCES ops.mon_plugin_release ON DELETE CASCADE;
ALTER TABLE ops.mon_plugin_metric ADD FOREIGN KEY (metric_code) REFERENCES ops.mon_metric ON DELETE RESTRICT;
ALTER TABLE ops.mon_task ADD FOREIGN KEY (plugin_id, plugin_version) REFERENCES ops.mon_plugin_release ON DELETE RESTRICT;
ALTER TABLE ops.mon_task_target ADD FOREIGN KEY (task_id) REFERENCES ops.mon_task ON DELETE CASCADE;
ALTER TABLE ops.mon_policy_rule ADD FOREIGN KEY (policy_id) REFERENCES ops.mon_policy ON DELETE CASCADE;
ALTER TABLE ops.mon_policy_release ADD FOREIGN KEY (policy_id) REFERENCES ops.mon_policy ON DELETE CASCADE;
ALTER TABLE ops.mon_policy_source ADD FOREIGN KEY (policy_id) REFERENCES ops.mon_policy ON DELETE CASCADE;
ALTER TABLE ops.mon_policy_counter ADD FOREIGN KEY (policy_id) REFERENCES ops.mon_policy ON DELETE CASCADE;
ALTER TABLE ops.alert_action ADD FOREIGN KEY (alert_id) REFERENCES ops.alert_event ON DELETE CASCADE;
ALTER TABLE ops.alert_ticket_rel ADD FOREIGN KEY (alert_id) REFERENCES ops.alert_event ON DELETE CASCADE;
ALTER TABLE ops.alert_ticket_rel ADD FOREIGN KEY (ticket_no) REFERENCES ops.ticket ON DELETE RESTRICT;
ALTER TABLE ops.alert_analysis ADD FOREIGN KEY (alert_id) REFERENCES ops.alert_event ON DELETE CASCADE;
ALTER TABLE ops.alert_shield_hit ADD FOREIGN KEY (rule_id) REFERENCES ops.alert_shield_rule ON DELETE CASCADE;
ALTER TABLE ops.alert_shield_hit ADD FOREIGN KEY (alert_id) REFERENCES ops.alert_event ON DELETE CASCADE;
