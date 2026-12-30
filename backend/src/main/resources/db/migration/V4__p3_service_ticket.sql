-- P3 服务台：流程 / SLA / 目录 / 工单扩展 / 邮件渠道 / 满意度回访。
-- 平滑扩展 V3 最小 ops.ticket，保持 P2 告警转单 INSERT 可用。

ALTER TABLE ops.ticket
    ADD COLUMN IF NOT EXISTS flow_id varchar(64),
    ADD COLUMN IF NOT EXISTS flow_version integer,
    ADD COLUMN IF NOT EXISTS catalog_id varchar(64),
    ADD COLUMN IF NOT EXISTS source varchar(32) NOT NULL DEFAULT 'WEB',
    ADD COLUMN IF NOT EXISTS biz_id varchar(64),
    ADD COLUMN IF NOT EXISTS biz_level varchar(32),
    ADD COLUMN IF NOT EXISTS urgency varchar(32) NOT NULL DEFAULT 'MEDIUM',
    ADD COLUMN IF NOT EXISTS applicant_id varchar(64),
    ADD COLUMN IF NOT EXISTS person_id varchar(64),
    ADD COLUMN IF NOT EXISTS current_stage_id varchar(64),
    ADD COLUMN IF NOT EXISTS sla_id varchar(64),
    ADD COLUMN IF NOT EXISTS sla_snapshot_id varchar(64),
    ADD COLUMN IF NOT EXISTS event_seq integer NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS submitted_at timestamptz(3),
    ADD COLUMN IF NOT EXISTS first_accepted_at timestamptz(3),
    ADD COLUMN IF NOT EXISTS finished_at timestamptz(3),
    ADD COLUMN IF NOT EXISTS closed_at timestamptz(3),
    ADD COLUMN IF NOT EXISTS close_mode varchar(32),
    ADD COLUMN IF NOT EXISTS suspend_seconds integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS plan_entry_date date,
    ADD COLUMN IF NOT EXISTS plan_leave_date date,
    ADD COLUMN IF NOT EXISTS reason varchar(1000),
    ADD COLUMN IF NOT EXISTS description varchar(4000),
    ADD COLUMN IF NOT EXISTS suspended_by varchar(64),
    ADD COLUMN IF NOT EXISTS stages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS materials_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS actions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS approvals_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS checks_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS sla_state_json jsonb;

CREATE INDEX IF NOT EXISTS idx_ticket_type_status ON ops.ticket (ticket_type, status) WHERE deleted = false;
CREATE INDEX IF NOT EXISTS idx_ticket_flow ON ops.ticket (flow_id) WHERE deleted = false;
CREATE INDEX IF NOT EXISTS idx_ticket_person ON ops.ticket (person_id) WHERE deleted = false AND person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ticket_applicant ON ops.ticket (applicant_id) WHERE deleted = false;

CREATE TABLE ops.flow_def (
    flow_id varchar(64) NOT NULL,
    flow_name varchar(128) NOT NULL,
    flow_type varchar(32) NOT NULL,
    entry_type varchar(32),
    current_flow_version integer NOT NULL DEFAULT 0,
    is_builtin boolean NOT NULL DEFAULT false,
    status varchar(32) NOT NULL,
    draft_version integer,
    stages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    materials_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (flow_id),
    CHECK (flow_type IN ('ENTRY', 'INCIDENT', 'REQUEST')),
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'DISABLED'))
);
CREATE UNIQUE INDEX ON ops.flow_def (flow_name) WHERE deleted = false;
CREATE INDEX ON ops.flow_def (flow_type, status) WHERE deleted = false;

CREATE TABLE ops.sla_policy (
    sla_id varchar(64) NOT NULL,
    sla_name varchar(128) NOT NULL,
    status varchar(32) NOT NULL,
    priority integer NOT NULL,
    flow_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    match_rules jsonb,
    response_target jsonb,
    resolve_target jsonb,
    start_cond jsonb,
    cancel_cond varchar(64),
    pause_cond varchar(64),
    stop_cond jsonb,
    reset_cond jsonb,
    calendar_json jsonb,
    escalation jsonb NOT NULL DEFAULT '[]'::jsonb,
    current_snapshot_id varchar(64),
    response_rate numeric(10,4),
    resolve_rate numeric(10,4),
    holiday_warning varchar(512),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (sla_id),
    CHECK (status IN ('DRAFT', 'ENABLED', 'DISABLED'))
);
CREATE UNIQUE INDEX ON ops.sla_policy (sla_name) WHERE deleted = false;

CREATE TABLE ops.svc_catalog (
    catalog_id varchar(64) NOT NULL,
    parent_id varchar(64),
    node_type varchar(32) NOT NULL,
    name varchar(128) NOT NULL,
    template_id varchar(64),
    flow_id varchar(64),
    sla_id varchar(64),
    biz_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
    acl jsonb NOT NULL DEFAULT '[]'::jsonb,
    status varchar(32) NOT NULL,
    sort_no integer NOT NULL DEFAULT 1,
    description varchar(512),
    icon varchar(128),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (catalog_id),
    CHECK (node_type IN ('CATEGORY', 'ITEM')),
    CHECK (status IN ('ONLINE', 'OFFLINE'))
);
CREATE UNIQUE INDEX ON ops.svc_catalog (parent_id, name) WHERE deleted = false;
CREATE INDEX ON ops.svc_catalog (status, node_type) WHERE deleted = false;

CREATE TABLE ops.mail_channel (
    channel_id varchar(64) NOT NULL,
    channel_name varchar(128) NOT NULL,
    mailbox varchar(256) NOT NULL,
    protocol varchar(16) NOT NULL,
    host varchar(256) NOT NULL,
    port integer NOT NULL,
    use_tls boolean NOT NULL DEFAULT true,
    username varchar(256) NOT NULL,
    secret_cipher varchar(512),
    smtp_host varchar(256),
    smtp_port integer,
    smtp_tls boolean NOT NULL DEFAULT true,
    ticket_type varchar(32) NOT NULL,
    default_biz_id varchar(64),
    flow_id varchar(64) NOT NULL,
    sender_policy varchar(32) NOT NULL,
    domains jsonb NOT NULL DEFAULT '[]'::jsonb,
    mapping jsonb NOT NULL DEFAULT '[]'::jsonb,
    poll_seconds integer NOT NULL DEFAULT 30,
    auto_reply boolean NOT NULL DEFAULT false,
    status varchar(32) NOT NULL,
    conn_status varchar(32) NOT NULL DEFAULT 'UNTESTED',
    fail_streak integer NOT NULL DEFAULT 0,
    today_created integer NOT NULL DEFAULT 0,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (channel_id),
    CHECK (status IN ('ENABLED', 'DISABLED')),
    CHECK (conn_status IN ('UNTESTED', 'SUCCESS', 'FAILED'))
);
CREATE UNIQUE INDEX ON ops.mail_channel (channel_name) WHERE deleted = false;
CREATE UNIQUE INDEX ON ops.mail_channel (mailbox) WHERE deleted = false;

CREATE TABLE ops.mail_inbox_log (
    inbox_id varchar(64) NOT NULL,
    channel_id varchar(64) NOT NULL,
    from_addr varchar(256),
    subject varchar(512),
    received_at timestamptz(3) NOT NULL,
    status varchar(32) NOT NULL,
    ticket_no varchar(64),
    fail_reason varchar(512),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (inbox_id)
);
CREATE INDEX ON ops.mail_inbox_log (channel_id, received_at DESC) WHERE deleted = false;

CREATE TABLE ops.survey (
    survey_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    priority integer NOT NULL,
    description varchar(512),
    status varchar(32) NOT NULL,
    current_survey_version integer NOT NULL DEFAULT 1,
    scale integer NOT NULL DEFAULT 5,
    valid_days integer NOT NULL DEFAULT 7,
    suggest_show boolean NOT NULL DEFAULT true,
    suggest_required_low boolean NOT NULL DEFAULT true,
    dimensions jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (survey_id),
    CHECK (status IN ('ENABLED', 'DISABLED'))
);
CREATE UNIQUE INDEX ON ops.survey (name) WHERE deleted = false;

CREATE TABLE ops.survey_respondent (
    respondent_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    current_respondent_version integer NOT NULL DEFAULT 1,
    config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (respondent_id)
);
CREATE UNIQUE INDEX ON ops.survey_respondent (name) WHERE deleted = false;

CREATE TABLE ops.survey_trigger (
    trigger_id varchar(64) NOT NULL,
    name varchar(128) NOT NULL,
    survey_id varchar(64) NOT NULL,
    respondent_id varchar(64) NOT NULL,
    events jsonb NOT NULL DEFAULT '[]'::jsonb,
    scope_mode varchar(32) NOT NULL,
    flow_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    delay_min integer NOT NULL DEFAULT 0,
    sample_pct integer NOT NULL DEFAULT 100,
    cooldown integer NOT NULL DEFAULT 3,
    status varchar(32) NOT NULL,
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (trigger_id),
    CHECK (status IN ('ENABLED', 'DISABLED'))
);
CREATE UNIQUE INDEX ON ops.survey_trigger (name) WHERE deleted = false;

CREATE TABLE ops.survey_answer (
    answer_id varchar(64) NOT NULL,
    survey_id varchar(64) NOT NULL,
    ticket_no varchar(64) NOT NULL,
    respondent_id varchar(64),
    scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    total_score numeric(10,4),
    suggestion varchar(2000),
    status varchar(32) NOT NULL,
    submitted_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (answer_id)
);
CREATE INDEX ON ops.survey_answer (survey_id, status) WHERE deleted = false;

CREATE TABLE ops.survey_followup (
    followup_id varchar(64) NOT NULL,
    answer_id varchar(64) NOT NULL,
    status varchar(32) NOT NULL,
    result varchar(2000),
    operator_id varchar(64),
    finished_at timestamptz(3),
    created_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    created_at timestamptz(3) NOT NULL DEFAULT now(),
    updated_by varchar(64) NOT NULL DEFAULT 'SYSTEM',
    updated_at timestamptz(3) NOT NULL DEFAULT now(),
    row_version integer NOT NULL DEFAULT 1,
    deleted boolean NOT NULL DEFAULT false,
    reset_epoch integer NOT NULL,
    PRIMARY KEY (followup_id)
);
CREATE UNIQUE INDEX ON ops.survey_followup (answer_id) WHERE deleted = false;
CREATE INDEX ON ops.survey_followup (status) WHERE deleted = false;
