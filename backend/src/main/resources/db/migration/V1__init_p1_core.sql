CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS demo_ctl;
CREATE SCHEMA IF NOT EXISTS filedata;

CREATE TABLE ops.sys_dept (
    dept_id varchar(64) NOT NULL,
    dept_name varchar(128) NOT NULL,
    head_user_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (dept_id)
);
CREATE INDEX ON ops.sys_dept (head_user_id);

CREATE TABLE ops.sys_role (
    role_code varchar(64) NOT NULL,
    role_name varchar(128) NOT NULL,
    data_scope text,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (role_code),
    CHECK (role_code IN ('R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8'))
);

CREATE TABLE ops.sys_user (
    user_id varchar(64) NOT NULL,
    person_id varchar(64) NOT NULL,
    username varchar(128) NOT NULL,
    email varchar(128) NOT NULL,
    dept_id varchar(64),
    password_hash varchar(512),
    status varchar(32) NOT NULL,
    auth_epoch integer NOT NULL DEFAULT 0,
    reassigned_epoch integer NOT NULL DEFAULT 0,
    can_handle_entry boolean NOT NULL DEFAULT false,
    last_login_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (user_id),
    UNIQUE (person_id),
    UNIQUE (username),
    UNIQUE (email),
    CHECK (status IN ('PENDING_ACTIVE', 'ACTIVE', 'DISABLED'))
);
CREATE INDEX ON ops.sys_user (status);
CREATE INDEX ON ops.sys_user (dept_id);

CREATE TABLE ops.sys_user_role (
    user_id varchar(64) NOT NULL,
    role_code varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (user_id, role_code)
);
CREATE INDEX ON ops.sys_user_role (role_code);

CREATE TABLE ops.sys_activation (
    activation_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    token_digest char(64) NOT NULL,
    expire_at timestamptz(3) NOT NULL,
    status varchar(32) NOT NULL,
    used_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (activation_id),
    UNIQUE (token_digest),
    CHECK (status IN ('ISSUED', 'USED', 'REVOKED', 'EXPIRED'))
);
CREATE UNIQUE INDEX ON ops.sys_activation (user_id) WHERE status = 'ISSUED';
CREATE INDEX ON ops.sys_activation (user_id);

CREATE TABLE ops.sys_session (
    session_id varchar(64) NOT NULL,
    session_digest char(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    auth_epoch integer NOT NULL,
    session_kind varchar(32) NOT NULL,
    expire_at timestamptz(3) NOT NULL,
    revoked_at timestamptz(3),
    recon_id varchar(64),
    recon_cockpit_id varchar(64),
    client_ip varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (session_id),
    UNIQUE (session_digest),
    CHECK (session_kind IN ('BUSINESS', 'CONSOLE'))
);
CREATE INDEX ON ops.sys_session (user_id);

CREATE TABLE ops.sys_group (
    group_id varchar(64) NOT NULL,
    group_name varchar(128) NOT NULL,
    deleted_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (group_id),
    CHECK (char_length(group_name) BETWEEN 1 AND 50),
    CHECK (deleted = (deleted_at IS NOT NULL))
);
CREATE UNIQUE INDEX ON ops.sys_group (group_name) WHERE deleted = false;

CREATE TABLE ops.sys_group_member (
    group_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX ON ops.sys_group_member (user_id);

CREATE TABLE ops.sys_space (
    space_id varchar(64) NOT NULL,
    space_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (space_id),
    UNIQUE (space_name)
);

CREATE TABLE ops.sys_space_member (
    space_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (space_id, user_id)
);
CREATE INDEX ON ops.sys_space_member (user_id);

CREATE TABLE ops.sys_param (
    param_key varchar(64) NOT NULL,
    param_value numeric(18,4) NOT NULL,
    min_value numeric(18,4) NOT NULL,
    max_value numeric(18,4) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (param_key),
    CHECK (param_key IN ('auto_close_days', 'gw_qps_limit', 'anomaly_min_count', 'anomaly_max_ratio'))
);

CREATE TABLE ops.sys_sequence (
    seq_key varchar(64) NOT NULL,
    next_val bigint NOT NULL DEFAULT 1,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (seq_key)
);

CREATE TABLE ops.sys_idempotency (
    request_id varchar(64) NOT NULL,
    actor_id varchar(64) NOT NULL,
    reset_epoch integer NOT NULL,
    operation varchar(128) NOT NULL,
    req_digest char(64) NOT NULL,
    result_json jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (reset_epoch, actor_id, operation, request_id)
);

CREATE TABLE ops.sys_event (
    event_id varchar(64) NOT NULL,
    event_type varchar(32) NOT NULL,
    object_type varchar(32) NOT NULL,
    object_id varchar(64) NOT NULL,
    event_seq integer NOT NULL,
    schema_ver integer NOT NULL DEFAULT 1,
    actor_id varchar(64) NOT NULL,
    payload jsonb NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    reset_epoch integer NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (event_id),
    UNIQUE (object_type, object_id, event_seq)
);
CREATE INDEX ON ops.sys_event (event_type, occurred_at);

CREATE TABLE ops.sys_event_consume (
    event_id varchar(64) NOT NULL,
    consumer_id varchar(32) NOT NULL,
    status varchar(32) NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    next_retry_at timestamptz(3),
    last_error text,
    skip_reason varchar(512),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (event_id, consumer_id),
    CHECK (consumer_id IN ('SURVEY', 'STATS', 'ALERT_LINK', 'NOTIFY', 'OFFBOARD', 'REASSIGN')),
    CHECK (status IN ('PENDING', 'SUCCESS', 'RETRYING', 'FAILED', 'SKIPPED'))
);
CREATE INDEX ON ops.sys_event_consume (consumer_id, status, next_retry_at);

CREATE TABLE ops.sys_event_effect (
    consumer_id varchar(64) NOT NULL,
    effect_key varchar(256) NOT NULL,
    event_id varchar(64) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (consumer_id, effect_key),
    CHECK (consumer_id IN ('SURVEY', 'STATS', 'ALERT_LINK', 'NOTIFY', 'OFFBOARD', 'REASSIGN'))
);
CREATE INDEX ON ops.sys_event_effect (event_id);

CREATE TABLE audit.sys_audit (
    audit_id varchar(64) NOT NULL,
    operator_id varchar(64) NOT NULL,
    operator_role varchar(128),
    object_type varchar(32) NOT NULL,
    object_id varchar(64),
    action varchar(64) NOT NULL,
    occurred_at timestamptz(3) NOT NULL,
    result varchar(32) NOT NULL,
    client_ip varchar(64),
    request_id varchar(64),
    reset_epoch integer NOT NULL,
    detail jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (audit_id),
    CHECK (result IN ('SUCCESS', 'DENIED', 'FAILED'))
);
CREATE INDEX ON audit.sys_audit (reset_epoch, occurred_at);
CREATE INDEX ON audit.sys_audit (object_type, object_id);
CREATE INDEX ON audit.sys_audit (operator_id, occurred_at);

CREATE TABLE ops.sys_notification (
    notify_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    dedup_key varchar(128) NOT NULL,
    title varchar(512) NOT NULL,
    body text,
    object_type varchar(32),
    object_id varchar(64),
    read_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (notify_id),
    UNIQUE (user_id, dedup_key)
);
CREATE INDEX ON ops.sys_notification (user_id, read_at);

CREATE TABLE ops.sys_file (
    file_id varchar(64) NOT NULL,
    file_name varchar(512) NOT NULL,
    mime_type varchar(128) NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 char(64) NOT NULL,
    storage_path varchar(512) NOT NULL,
    owner_type varchar(32),
    owner_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (file_id)
);
CREATE INDEX ON ops.sys_file (owner_type, owner_id);

CREATE TABLE ops.sys_job (
    job_id varchar(64) NOT NULL,
    job_type varchar(32) NOT NULL,
    owner_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    done_count integer NOT NULL DEFAULT 0,
    total_count integer,
    step_name varchar(128),
    result_json jsonb,
    error_msg text,
    lease_until timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (job_id),
    CHECK (status IN ('WAITING', 'RUNNING', 'SUCCESS', 'FAILED'))
);
CREATE INDEX ON ops.sys_job (status, lease_until);

CREATE TABLE ops.sys_conn_test (
    test_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    source_kind varchar(64) NOT NULL,
    source_id varchar(64),
    config_digest char(64) NOT NULL,
    conn_status varchar(64) NOT NULL,
    conn_error varchar(64),
    checked_at timestamptz(3) NOT NULL,
    expire_at timestamptz(3) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (test_id),
    CHECK (source_kind IN ('VIS', 'RPT')),
    CHECK (conn_status IN ('SUCCESS', 'FAILED'))
);
CREATE INDEX ON ops.sys_conn_test (user_id, checked_at);
CREATE INDEX ON ops.sys_conn_test (expire_at);

CREATE TABLE demo_ctl.demo_control (
    ctrl_id varchar(64) NOT NULL,
    reset_epoch integer NOT NULL DEFAULT 1,
    t0 timestamptz(3) NOT NULL,
    paused boolean NOT NULL DEFAULT false,
    reset_job_id varchar(64),
    reset_step integer,
    reset_status varchar(32),
    cred_digest char(64),
    diff_json jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (ctrl_id),
    CHECK (reset_status IN ('RUNNING', 'SUCCESS', 'FAILED'))
);

CREATE TABLE ops.demo_fixture (
    fixture_run_id varchar(64) NOT NULL,
    fixture_code varchar(64) NOT NULL,
    reset_epoch integer NOT NULL,
    params jsonb,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (fixture_run_id),
    CHECK (status IN ('ACTIVE', 'FINISHED'))
);

CREATE TABLE ops.cmdb_company (
    company_id varchar(64) NOT NULL,
    company_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (company_id)
);

CREATE TABLE ops.cmdb_func_group (
    func_group_id varchar(64) NOT NULL,
    group_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (func_group_id)
);

CREATE TABLE ops.cmdb_person (
    person_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    emp_no varchar(64) NOT NULL,
    email varchar(128) NOT NULL,
    mobile varchar(64),
    person_type varchar(32) NOT NULL,
    company_id varchar(64) NOT NULL,
    func_group_id varchar(64) NOT NULL,
    sponsor_user_id varchar(64),
    user_id varchar(64),
    onboard_role varchar(32) NOT NULL DEFAULT 'R7',
    admin_created boolean NOT NULL,
    presence_status varchar(32) NOT NULL,
    skills jsonb,
    onboarded_at timestamptz(3),
    offboarded_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (person_id),
    UNIQUE (emp_no),
    UNIQUE (email),
    UNIQUE (user_id),
    CHECK (presence_status IN ('WAIT_ENTRY', 'READY', 'ONSITE', 'OFFBOARDED')),
    CHECK (person_type IN ('INTERNAL', 'OUTSOURCE')),
    CHECK (onboard_role IN ('R4', 'R7'))
);
CREATE INDEX ON ops.cmdb_person (presence_status);
CREATE INDEX ON ops.cmdb_person (func_group_id);
CREATE INDEX ON ops.cmdb_person (company_id);
CREATE INDEX ON ops.cmdb_person (sponsor_user_id);

CREATE TABLE ops.cmdb_service_level (
    svc_level varchar(64) NOT NULL,
    availability_pct numeric(18,4),
    response_sec integer,
    resolve_sec integer,
    default_alert_level varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (svc_level)
);

CREATE TABLE ops.cmdb_project (
    project_id varchar(64) NOT NULL,
    project_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (project_id)
);

CREATE TABLE ops.cmdb_org (
    org_id varchar(64) NOT NULL,
    org_name varchar(128) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (org_id)
);

CREATE TABLE ops.cmdb_biz (
    biz_id varchar(64) NOT NULL,
    biz_name varchar(128) NOT NULL,
    org_id varchar(64),
    project_id varchar(64) NOT NULL,
    supplier_id varchar(64),
    owner_user_id varchar(64) NOT NULL,
    ops_owner_user_id varchar(64),
    lifecycle varchar(32) NOT NULL,
    biz_level varchar(32) NOT NULL,
    svc_level varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (biz_id),
    CHECK (lifecycle IN ('BUILDING', 'RUNNING', 'CHANGING', 'OFFLINE')),
    CHECK (biz_level IN ('L1', 'L2', 'L3'))
);
CREATE INDEX ON ops.cmdb_biz (project_id);
CREATE INDEX ON ops.cmdb_biz (org_id);
CREATE INDEX ON ops.cmdb_biz (supplier_id);
CREATE INDEX ON ops.cmdb_biz (owner_user_id);
CREATE INDEX ON ops.cmdb_biz (ops_owner_user_id);
CREATE INDEX ON ops.cmdb_biz (svc_level);

CREATE TABLE ops.cmdb_cluster (
    cluster_id varchar(64) NOT NULL,
    cluster_name varchar(128) NOT NULL,
    biz_id varchar(64) NOT NULL,
    env varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (cluster_id),
    CHECK (env IN ('PROD', 'TEST'))
);
CREATE INDEX ON ops.cmdb_cluster (biz_id);

CREATE TABLE ops.cmdb_module (
    module_id varchar(64) NOT NULL,
    module_name varchar(128) NOT NULL,
    cluster_id varchar(64) NOT NULL,
    module_type varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (module_id),
    CHECK (module_type IN ('INFER', 'TRAIN', 'ACCESS', 'STORAGE'))
);
CREATE INDEX ON ops.cmdb_module (cluster_id);

CREATE TABLE ops.cmdb_ci (
    ci_id varchar(64) NOT NULL,
    ci_type varchar(32) NOT NULL,
    ci_name varchar(128) NOT NULL,
    checked_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ci_id),
    CHECK (ci_type IN ('HOST', 'NETDEV', 'SERVICE'))
);
CREATE INDEX ON ops.cmdb_ci (ci_type);

CREATE TABLE ops.cmdb_device_model (
    device_model varchar(64) NOT NULL,
    model_desc varchar(512),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (device_model)
);

CREATE TABLE ops.cmdb_host (
    ci_id varchar(64) NOT NULL,
    module_id varchar(64) NOT NULL,
    hostname varchar(128) NOT NULL,
    intranet_ip varchar(64) NOT NULL,
    bmc_ip varchar(64),
    vendor varchar(64),
    device_model varchar(64) NOT NULL,
    os varchar(128) NOT NULL,
    cpu_cores integer,
    mem_gb integer,
    disk_gb integer,
    room varchar(64),
    rack varchar(64),
    rack_unit varchar(64),
    run_status varchar(32) NOT NULL,
    rack_date date,
    warranty_date date,
    card_count integer,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ci_id),
    UNIQUE (intranet_ip),
    UNIQUE (hostname),
    CHECK (run_status IN ('ONLINE', 'OFFLINE'))
);
CREATE INDEX ON ops.cmdb_host (module_id);
CREATE INDEX ON ops.cmdb_host (device_model);

CREATE TABLE ops.cmdb_card (
    card_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    slot_no integer NOT NULL,
    chip_model varchar(64),
    vram_gb integer,
    rated_watt integer,
    driver_ver varchar(64),
    firmware_ver varchar(64),
    health_status varchar(32),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (card_id),
    UNIQUE (ci_id, slot_no),
    CHECK (health_status IN ('HEALTHY', 'FAULT'))
);

CREATE TABLE ops.cmdb_netdev (
    ci_id varchar(64) NOT NULL,
    device_name varchar(128) NOT NULL,
    mgmt_ip varchar(64) NOT NULL,
    biz_id varchar(64) NOT NULL,
    owner_user_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ci_id),
    UNIQUE (mgmt_ip)
);
CREATE INDEX ON ops.cmdb_netdev (biz_id);
CREATE INDEX ON ops.cmdb_netdev (owner_user_id);

CREATE TABLE ops.cmdb_net_port (
    port_id varchar(64) NOT NULL,
    netdev_ci_id varchar(64) NOT NULL,
    port_no varchar(64) NOT NULL,
    bandwidth varchar(64),
    host_ci_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (port_id),
    UNIQUE (netdev_ci_id, port_no)
);
CREATE INDEX ON ops.cmdb_net_port (host_ci_id);

CREATE TABLE ops.cmdb_service (
    ci_id varchar(64) NOT NULL,
    process_name varchar(128) NOT NULL,
    start_cmd varchar(512) NOT NULL,
    port integer NOT NULL,
    protocol varchar(32),
    health_check varchar(512) NOT NULL,
    host_ci_id varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (ci_id)
);
CREATE INDEX ON ops.cmdb_service (host_ci_id);

CREATE TABLE ops.cmdb_relation (
    rel_id varchar(64) NOT NULL,
    src_ci_id varchar(64) NOT NULL,
    dst_ci_id varchar(64) NOT NULL,
    rel_type varchar(32) NOT NULL,
    valid_from timestamptz(3) NOT NULL,
    valid_to timestamptz(3),
    source varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (rel_id),
    CHECK (rel_type IN ('RUNS_ON', 'DEPENDS_ON', 'CONNECTS_TO')),
    CHECK (source IN ('MANUAL', 'SYNC', 'DISCOVER'))
);
CREATE UNIQUE INDEX ON ops.cmdb_relation (src_ci_id, rel_type, dst_ci_id) WHERE valid_to IS NULL;
CREATE INDEX ON ops.cmdb_relation (dst_ci_id);
CREATE INDEX ON ops.cmdb_relation (src_ci_id);

CREATE TABLE ops.cmdb_person_biz (
    pb_id varchar(64) NOT NULL,
    person_id varchar(64) NOT NULL,
    biz_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    source_ticket_no varchar(64),
    valid_from timestamptz(3),
    valid_to timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (pb_id),
    CHECK (status IN ('PENDING', 'ACTIVE', 'EXPIRED'))
);
CREATE UNIQUE INDEX ON ops.cmdb_person_biz (person_id, biz_id) WHERE status <> 'EXPIRED';
CREATE INDEX ON ops.cmdb_person_biz (biz_id, status);
CREATE INDEX ON ops.cmdb_person_biz (person_id);

CREATE TABLE ops.cmdb_maintainer (
    maint_id varchar(64) NOT NULL,
    person_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    is_primary boolean NOT NULL DEFAULT false,
    status varchar(32) NOT NULL,
    valid_from timestamptz(3),
    valid_to timestamptz(3),
    source_ticket_no varchar(64),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (maint_id),
    CHECK (status IN ('PENDING', 'ACTIVE', 'EXPIRED'))
);
CREATE UNIQUE INDEX ON ops.cmdb_maintainer (person_id, ci_id) WHERE status <> 'EXPIRED';
CREATE UNIQUE INDEX ON ops.cmdb_maintainer (ci_id) WHERE status = 'ACTIVE' AND is_primary;
CREATE INDEX ON ops.cmdb_maintainer (ci_id, status);
CREATE INDEX ON ops.cmdb_maintainer (person_id, status);

CREATE TABLE ops.offboard_record (
    offboard_id varchar(64) NOT NULL,
    person_id varchar(64) NOT NULL,
    reason varchar(512) NOT NULL,
    operator_id varchar(64) NOT NULL,
    started_at timestamptz(3) NOT NULL,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (offboard_id),
    UNIQUE (person_id),
    CHECK (status IN ('RUNNING', 'FAILED', 'DONE'))
);
CREATE INDEX ON ops.offboard_record (operator_id);

CREATE TABLE ops.offboard_item (
    item_id varchar(64) NOT NULL,
    offboard_id varchar(64) NOT NULL,
    item_type varchar(32) NOT NULL,
    target_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    result_msg varchar(512),
    finished_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (item_id),
    UNIQUE (offboard_id, item_type),
    CHECK (status IN ('PENDING', 'RUNNING', 'DONE', 'FAILED')),
    CHECK (item_type IN ('ACCOUNT', 'MAINTAIN', 'GW_GRANT', 'LLM_GRANT', 'TOKEN', 'MEMBERSHIP', 'WORKLOAD'))
);

CREATE TABLE ops.offboard_handover (
    offboard_id varchar(64) NOT NULL,
    ci_id varchar(64) NOT NULL,
    target_person_id varchar(64),
    result varchar(32),
    maint_id varchar(64),
    done_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (offboard_id, ci_id),
    CHECK (result IN ('PROMOTED', 'CREATED', 'SKIPPED')),
    CHECK ((result IS NULL) = (done_at IS NULL))
);
CREATE INDEX ON ops.offboard_handover (ci_id);
CREATE INDEX ON ops.offboard_handover (target_person_id);
CREATE INDEX ON ops.offboard_handover (maint_id);

CREATE TABLE ops.gw_app (
    app_id varchar(64) NOT NULL,
    app_name varchar(128) NOT NULL,
    space_id varchar(64) NOT NULL,
    owner_user_id varchar(64) NOT NULL,
    biz_id varchar(64),
    status varchar(32) NOT NULL DEFAULT 'ACTIVE',
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (app_id),
    UNIQUE (app_name),
    CHECK (status IN ('ACTIVE', 'DISABLED'))
);
CREATE INDEX ON ops.gw_app (space_id);
CREATE INDEX ON ops.gw_app (owner_user_id);
CREATE INDEX ON ops.gw_app (biz_id);

CREATE TABLE ops.gw_app_member (
    app_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    member_role varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (app_id, user_id),
    CHECK (member_role IN ('OWNER', 'MEMBER'))
);
CREATE UNIQUE INDEX ON ops.gw_app_member (app_id) WHERE member_role = 'OWNER';
CREATE INDEX ON ops.gw_app_member (user_id);

CREATE TABLE ops.app_credential (
    credential_id varchar(64) NOT NULL,
    app_id varchar(64) NOT NULL,
    secret_digest char(64) NOT NULL,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (credential_id),
    CHECK (status IN ('ACTIVE', 'REVOKED'))
);
CREATE UNIQUE INDEX ON ops.app_credential (app_id) WHERE status = 'ACTIVE';
CREATE INDEX ON ops.app_credential (app_id);

CREATE TABLE ops.user_token (
    token_id varchar(64) NOT NULL,
    app_id varchar(64) NOT NULL,
    user_id varchar(64) NOT NULL,
    purpose varchar(32) NOT NULL,
    token_digest char(64) NOT NULL,
    expire_at timestamptz(3),
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (token_id),
    UNIQUE (token_digest),
    CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
    CHECK (purpose IN ('LLM', 'GW'))
);
CREATE INDEX ON ops.user_token (user_id, status);
CREATE INDEX ON ops.user_token (app_id);

ALTER TABLE ops.sys_dept ADD FOREIGN KEY (head_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_user ADD FOREIGN KEY (person_id) REFERENCES ops.cmdb_person ON DELETE RESTRICT;
ALTER TABLE ops.sys_user ADD FOREIGN KEY (dept_id) REFERENCES ops.sys_dept ON DELETE RESTRICT;
ALTER TABLE ops.sys_user_role ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_user_role ADD FOREIGN KEY (role_code) REFERENCES ops.sys_role ON DELETE RESTRICT;
ALTER TABLE ops.sys_activation ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_session ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_group_member ADD FOREIGN KEY (group_id) REFERENCES ops.sys_group ON DELETE RESTRICT;
ALTER TABLE ops.sys_group_member ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_space_member ADD FOREIGN KEY (space_id) REFERENCES ops.sys_space ON DELETE RESTRICT;
ALTER TABLE ops.sys_space_member ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.sys_event_consume ADD FOREIGN KEY (event_id) REFERENCES ops.sys_event ON DELETE RESTRICT;
ALTER TABLE ops.sys_notification ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person ADD FOREIGN KEY (company_id) REFERENCES ops.cmdb_company ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person ADD FOREIGN KEY (func_group_id) REFERENCES ops.cmdb_func_group ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person ADD FOREIGN KEY (sponsor_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (org_id) REFERENCES ops.cmdb_org ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (project_id) REFERENCES ops.cmdb_project ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (supplier_id) REFERENCES ops.cmdb_company ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (owner_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (ops_owner_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_biz ADD FOREIGN KEY (svc_level) REFERENCES ops.cmdb_service_level ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_cluster ADD FOREIGN KEY (biz_id) REFERENCES ops.cmdb_biz ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_module ADD FOREIGN KEY (cluster_id) REFERENCES ops.cmdb_cluster ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_host ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_ci ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_host ADD FOREIGN KEY (module_id) REFERENCES ops.cmdb_module ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_host ADD FOREIGN KEY (device_model) REFERENCES ops.cmdb_device_model ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_card ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_host ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_netdev ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_ci ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_netdev ADD FOREIGN KEY (biz_id) REFERENCES ops.cmdb_biz ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_netdev ADD FOREIGN KEY (owner_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_net_port ADD FOREIGN KEY (netdev_ci_id) REFERENCES ops.cmdb_netdev ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_net_port ADD FOREIGN KEY (host_ci_id) REFERENCES ops.cmdb_host ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_service ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_ci ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_service ADD FOREIGN KEY (host_ci_id) REFERENCES ops.cmdb_host ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_relation ADD FOREIGN KEY (src_ci_id) REFERENCES ops.cmdb_ci ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_relation ADD FOREIGN KEY (dst_ci_id) REFERENCES ops.cmdb_ci ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person_biz ADD FOREIGN KEY (person_id) REFERENCES ops.cmdb_person ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_person_biz ADD FOREIGN KEY (biz_id) REFERENCES ops.cmdb_biz ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_maintainer ADD FOREIGN KEY (person_id) REFERENCES ops.cmdb_person ON DELETE RESTRICT;
ALTER TABLE ops.cmdb_maintainer ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_host ON DELETE RESTRICT;
ALTER TABLE ops.offboard_record ADD FOREIGN KEY (person_id) REFERENCES ops.cmdb_person ON DELETE RESTRICT;
ALTER TABLE ops.offboard_record ADD FOREIGN KEY (operator_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.offboard_item ADD FOREIGN KEY (offboard_id) REFERENCES ops.offboard_record ON DELETE RESTRICT;
ALTER TABLE ops.offboard_handover ADD FOREIGN KEY (offboard_id) REFERENCES ops.offboard_record ON DELETE RESTRICT;
ALTER TABLE ops.offboard_handover ADD FOREIGN KEY (ci_id) REFERENCES ops.cmdb_host ON DELETE RESTRICT;
ALTER TABLE ops.offboard_handover ADD FOREIGN KEY (target_person_id) REFERENCES ops.cmdb_person ON DELETE RESTRICT;
ALTER TABLE ops.offboard_handover ADD FOREIGN KEY (maint_id) REFERENCES ops.cmdb_maintainer ON DELETE RESTRICT;
ALTER TABLE ops.gw_app ADD FOREIGN KEY (space_id) REFERENCES ops.sys_space ON DELETE RESTRICT;
ALTER TABLE ops.gw_app ADD FOREIGN KEY (owner_user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.gw_app ADD FOREIGN KEY (biz_id) REFERENCES ops.cmdb_biz ON DELETE RESTRICT;
ALTER TABLE ops.gw_app_member ADD FOREIGN KEY (app_id) REFERENCES ops.gw_app ON DELETE RESTRICT;
ALTER TABLE ops.gw_app_member ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;
ALTER TABLE ops.app_credential ADD FOREIGN KEY (app_id) REFERENCES ops.gw_app ON DELETE RESTRICT;
ALTER TABLE ops.user_token ADD FOREIGN KEY (app_id) REFERENCES ops.gw_app ON DELETE RESTRICT;
ALTER TABLE ops.user_token ADD FOREIGN KEY (user_id) REFERENCES ops.sys_user ON DELETE RESTRICT;

-- 同一事务可以先插入人员，再补录担保账号；检查提交时的最终行。
CREATE FUNCTION ops.require_person_sponsor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM ops.cmdb_person WHERE person_id = NEW.person_id AND sponsor_user_id IS NULL) THEN
        RAISE EXCEPTION 'sponsor_user_id is required' USING ERRCODE = '23502';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER require_person_sponsor
AFTER INSERT OR UPDATE ON ops.cmdb_person
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops.require_person_sponsor();
