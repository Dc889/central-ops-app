package com.centralops.sys;

import com.centralops.common.DateTimes;
import com.centralops.ticket.P3Json;
import com.centralops.ticket.P3Values;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** P3 服务台演示种子：按主键幂等补齐，对齐 mock/data/p3.mjs。 */
@Component
public class DemoP3Seeder {
    private static final List<Map<String, Object>> ACL_ALL = List.of(aclAll());

    private final JdbcTemplate jdbc;
    private final P3Json json;

    public DemoP3Seeder(JdbcTemplate jdbc, P3Json json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Transactional
    public void ensureP3Seed(int epoch) {
        seedPersons(epoch);
        seedFlows(epoch);
        seedSlas(epoch);
        seedCatalogs(epoch);
        seedMail(epoch);
        seedSurveys(epoch);
        seedTickets(epoch);
        seedSequences(epoch);
    }

    private void seedPersons(int epoch) {
        for (Map<String, Object> p : P3Values.PERSONS) {
            String id = (String) p.get("person_id");
            jdbc.update(
                    """
                    INSERT INTO ops.cmdb_person (
                        person_id, name, emp_no, email, person_type, company_id, func_group_id,
                        sponsor_user_id, onboard_role, admin_created, presence_status, reset_epoch
                    ) VALUES (?, ?, ?, ?, 'OUTSOURCE', 'CO-001', 'FG-001', ?, 'R7', true, 'WAIT_ENTRY', ?)
                    ON CONFLICT DO NOTHING
                    """,
                    id, p.get("name"), "E" + id.substring(1), id.toLowerCase() + "@demo.example",
                    p.get("sponsor_user_id"), epoch);
        }
    }

    private void seedFlows(int epoch) {
        insertFlow("FL000001", "常驻人员入场流程", "ENTRY", "RESIDENT", 1, false, "PUBLISHED", null, 2,
                P3Values.ENTRY_STAGES, P3Values.ENTRY_MATERIALS, t(9, 10), epoch);
        insertFlow("FL000002", "临时人员入场流程", "ENTRY", "TEMP", 1, false, "PUBLISHED", null, 2,
                P3Values.ENTRY_STAGES, P3Values.ENTRY_MATERIALS, t(9, 20), epoch);
        insertFlow("FL000003", "紧急入场流程", "ENTRY", "URGENT", 0, false, "DRAFT", 1, 1,
                P3Values.ENTRY_STAGES, P3Values.ENTRY_MATERIALS, t(9, 30), epoch);
        insertFlow("FL900001", "事件处理流程", "INCIDENT", null, 1, true, "PUBLISHED", null, 1,
                P3Values.REQUEST_STAGES, List.of(), t(8, 0), epoch);
        insertFlow("FL900002", "服务请求流程", "REQUEST", null, 1, true, "PUBLISHED", null, 1,
                P3Values.REQUEST_STAGES, List.of(), t(8, 0), epoch);
    }

    private void insertFlow(
            String id, String name, String type, String entryType, int version, boolean builtin, String status,
            Integer draft, int rowVersion, List<Map<String, Object>> stages, List<?> materials,
            OffsetDateTime updated, int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.flow_def (
                    flow_id, flow_name, flow_type, entry_type, current_flow_version, is_builtin, status,
                    draft_version, stages_json, materials_json, row_version, reset_epoch, updated_at, created_at
                ) VALUES (?,?,?,?,?,?,?,?,?::jsonb,?::jsonb,?,?,?,?)
                ON CONFLICT DO NOTHING
                """,
                id, name, type, entryType, version, builtin, status, draft,
                json.write(stages), json.write(materials), rowVersion, epoch, updated, updated);
    }

    private void seedSlas(int epoch) {
        insertSla("SLA000001", "核心业务入场服务", "ENABLED", List.of("FL000001"), 10,
                Map.of("logic", "AND", "conditions", List.of(Map.of("field", "biz_level", "op", "EQ", "value", "L1"))),
                Map.of("value", 2, "unit", "HOUR"), Map.of("value", 24, "unit", "HOUR"),
                Map.of("response", "SUBMITTED", "resolve", "SUBMITTED"), "CANCEL_ON_ABORT", "SUSPEND_RETURN",
                Map.of("response", "STAGE_ACCEPTED", "resolve", "FINISHED"), Map.of(),
                Map.of("work_hours", List.of(Map.of("days", List.of(1, 2, 3, 4, 5), "start", "09:00", "end", "18:00")),
                        "use_holiday", true),
                List.of(Map.of("pct", 80, "target", "HANDLER")), "SLAS000001", 0.96, 0.92, 2, t(9, 40), epoch);
        insertSla("SLA000002", "一般业务入场服务", "ENABLED", List.of("FL000001", "FL000002"), 50,
                Map.of("logic", "AND", "conditions", List.of()),
                Map.of("value", 4, "unit", "HOUR"), Map.of("value", 3, "unit", "WORKDAY"),
                Map.of("response", "SUBMITTED", "resolve", "SUBMITTED"), "CANCEL_ON_ABORT", "SUSPEND_RETURN",
                Map.of("response", "STAGE_ACCEPTED", "resolve", "FINISHED"), Map.of(),
                Map.of("work_hours", List.of(Map.of("days", List.of(1, 2, 3, 4, 5), "start", "09:00", "end", "18:00")),
                        "use_holiday", false),
                List.of(), "SLAS000002", 0.9, 0.88, 1, t(9, 45), epoch);
        insertSla("SLA000003", "紧急服务请求", "ENABLED", List.of("FL900002"), 1,
                Map.of("logic", "AND", "conditions", List.of(Map.of("field", "urgency", "op", "EQ", "value", "CRITICAL"))),
                Map.of("value", 30, "unit", "MINUTE"), Map.of("value", 2, "unit", "HOUR"),
                Map.of("response", "SUBMITTED", "resolve", "SUBMITTED"), "CANCEL_ON_ABORT", "SUSPEND_RETURN",
                Map.of("response", "STAGE_ACCEPTED", "resolve", "FINISHED"), Map.of(),
                Map.of("work_hours", "ALL_DAY", "use_holiday", false),
                List.of(), "SLAS000003", 1.0, 0.95, 1, t(9, 50), epoch);
        insertSla("SLA000004", "临时入场服务", "DRAFT", List.of(), 80,
                Map.of("logic", "AND", "conditions", List.of()),
                Map.of("value", 8, "unit", "HOUR"), Map.of("value", 5, "unit", "WORKDAY"),
                Map.of("response", "SUBMITTED", "resolve", "FIRST_ACCEPTED"), "CANCEL_ON_ABORT", "SUSPEND_RETURN",
                Map.of("response", "STAGE_ACCEPTED", "resolve", "CLOSED"), Map.of(),
                Map.of("work_hours", List.of(Map.of("days", List.of(1, 2, 3, 4, 5), "start", "09:00", "end", "18:00")),
                        "use_holiday", false),
                List.of(), null, null, null, 1, t(10, 0), epoch);
    }

    private void insertSla(
            String id, String name, String status, List<String> flowIds, int priority,
            Object match, Object resp, Object resolve, Object start, String cancel, String pause,
            Object stop, Object reset, Object calendar, Object escalation, String snapshot,
            Double respRate, Double resolveRate, int rowVersion, OffsetDateTime updated, int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.sla_policy (
                    sla_id, sla_name, status, priority, flow_ids, match_rules, response_target, resolve_target,
                    start_cond, cancel_cond, pause_cond, stop_cond, reset_cond, calendar_json, escalation,
                    current_snapshot_id, response_rate, resolve_rate, row_version, reset_epoch, updated_at, created_at
                ) VALUES (?,?,?,?,?::jsonb,?::jsonb,?::jsonb,?::jsonb,?::jsonb,?,?,?::jsonb,?::jsonb,?::jsonb,?::jsonb,?,?,?,?,?,?,?)
                ON CONFLICT DO NOTHING
                """,
                id, name, status, priority, json.write(flowIds), json.write(match), json.write(resp), json.write(resolve),
                json.write(start), cancel, pause, json.write(stop), json.write(reset), json.write(calendar),
                json.write(escalation), snapshot, respRate, resolveRate, rowVersion, epoch, updated, updated);
    }

    private void seedCatalogs(int epoch) {
        insertCatalog("CAT000001", null, "CATEGORY", "人员入场", null, null, null, List.of(),
                ACL_ALL, "ONLINE", 1, null, 1, t(10, 10), epoch);
        insertCatalog("CAT000002", "CAT000001", "ITEM", "核心系统驻场入场", "TPL01", "FL000001", "SLA000001",
                List.of("BIZ-001"), List.of(Map.of("subject_type", "GROUP", "subject_id", "GRP-APPLICANT")),
                "ONLINE", 1, "核心业务系统驻场人员入场申请", 2, t(10, 12), epoch);
        insertCatalog("CAT000003", "CAT000001", "ITEM", "临时人员入场", "TPL02", "FL000002", "SLA000002",
                List.of(), ACL_ALL, "ONLINE", 2, "短期驻场人员入场申请", 1, t(10, 14), epoch);
        insertCatalog("CAT000004", null, "CATEGORY", "服务请求", null, null, null, List.of(),
                ACL_ALL, "ONLINE", 2, null, 1, t(10, 16), epoch);
        insertCatalog("CAT000005", "CAT000004", "ITEM", "账号权限申请", null, "FL900002", "SLA000003",
                List.of(), ACL_ALL, "OFFLINE", 1, "业务系统账号与权限开通", 1, t(10, 18), epoch);
    }

    private void insertCatalog(
            String id, String parent, String nodeType, String name, String template, String flow, String sla,
            List<?> bizScope, List<?> acl, String status, int sortNo, String desc, int rowVersion,
            OffsetDateTime updated, int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.svc_catalog (
                    catalog_id, parent_id, node_type, name, template_id, flow_id, sla_id, biz_scope, acl,
                    status, sort_no, description, row_version, reset_epoch, updated_at, created_at
                ) VALUES (?,?,?,?,?,?,?,?::jsonb,?::jsonb,?,?,?,?,?,?,?)
                ON CONFLICT DO NOTHING
                """,
                id, parent, nodeType, name, template, flow, sla, json.write(bizScope), json.write(acl),
                status, sortNo, desc, rowVersion, epoch, updated, updated);
    }

    private void seedMail(int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.mail_channel (
                    channel_id, channel_name, mailbox, protocol, host, port, use_tls, username, secret_cipher,
                    smtp_host, smtp_port, smtp_tls, ticket_type, default_biz_id, flow_id, sender_policy,
                    domains, mapping, poll_seconds, auto_reply, status, conn_status, fail_streak, today_created,
                    row_version, reset_epoch, updated_at, created_at
                ) VALUES (
                    'MAIL000001', '入场申请邮箱', 'entry@demo.example', 'IMAP', 'imap.demo.example', 993, true,
                    'entry@demo.example', null, 'smtp.demo.example', 465, true, 'ENTRY', 'BIZ-001',
                    'FL000001', 'PLATFORM_USER', '[]'::jsonb, '[]'::jsonb, 30, true, 'ENABLED', 'SUCCESS', 0, 2,
                    2, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                epoch, t(10, 30), t(10, 30));
        jdbc.update(
                """
                INSERT INTO ops.mail_channel (
                    channel_id, channel_name, mailbox, protocol, host, port, use_tls, username, secret_cipher,
                    smtp_host, smtp_port, smtp_tls, ticket_type, default_biz_id, flow_id, sender_policy,
                    domains, mapping, poll_seconds, auto_reply, status, conn_status, fail_streak, today_created,
                    row_version, reset_epoch, updated_at, created_at
                ) VALUES (
                    'MAIL000002', '服务请求邮箱', 'request@demo.example', 'POP3', 'pop.demo.example', 995, true,
                    'request@demo.example', null, 'smtp.demo.example', 465, true, 'REQUEST', 'BIZ-002',
                    'FL900002', 'DOMAIN', ?::jsonb, '[]'::jsonb, 60, false, 'DISABLED', 'UNTESTED', 0, 0,
                    1, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                json.write(List.of("demo.example")), epoch, t(10, 32), t(10, 32));
        jdbc.update(
                """
                INSERT INTO ops.mail_inbox_log (
                    inbox_id, channel_id, from_addr, subject, received_at, status, ticket_no, reset_epoch, created_at, updated_at
                ) VALUES ('INB000001', 'MAIL000001', 'apply01@demo.example', '驻场入场申请 P000103', ?, 'CREATED', 'TK202612290005', ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                t(11, 0), epoch, t(11, 0), t(11, 0));
        jdbc.update(
                """
                INSERT INTO ops.mail_inbox_log (
                    inbox_id, channel_id, from_addr, subject, received_at, status, ticket_no, reset_epoch, created_at, updated_at
                ) VALUES ('INB000002', 'MAIL000002', 'guest@demo.example', '账号开通', ?, 'PENDING_CONFIRM', null, ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                t(11, 20), epoch, t(11, 20), t(11, 20));
    }

    private void seedSurveys(int epoch) {
        List<Map<String, Object>> dims1 = List.of(
                Map.of("dim_id", "D1", "dim_name", "响应速度", "sort_no", 1, "required", true),
                Map.of("dim_id", "D2", "dim_name", "处理质量", "sort_no", 2, "required", true),
                Map.of("dim_id", "D3", "dim_name", "服务沟通", "sort_no", 3, "required", true));
        List<Map<String, Object>> dims2 = List.of(
                Map.of("dim_id", "D1", "dim_name", "响应速度", "sort_no", 1, "required", true),
                Map.of("dim_id", "D2", "dim_name", "办理结果", "sort_no", 2, "required", true));
        jdbc.update(
                """
                INSERT INTO ops.survey (
                    survey_id, name, priority, description, status, current_survey_version, scale, valid_days,
                    suggest_show, suggest_required_low, dimensions, row_version, reset_epoch, updated_at, created_at
                ) VALUES (
                    'SV000001', '入场服务满意度问卷', 10, '入场工单结束后发送', 'ENABLED', 1, 5, 7, true, true,
                    ?::jsonb, 2, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                json.write(dims1), epoch, t(13, 0), t(13, 0));
        jdbc.update(
                """
                INSERT INTO ops.survey (
                    survey_id, name, priority, description, status, current_survey_version, scale, valid_days,
                    suggest_show, suggest_required_low, dimensions, row_version, reset_epoch, updated_at, created_at
                ) VALUES (
                    'SV000002', '服务请求满意度问卷', 20, null, 'DISABLED', 1, 5, 7, true, true,
                    ?::jsonb, 1, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                json.write(dims2), epoch, t(13, 5), t(13, 5));

        Map<String, Object> cfg1 = respondentConfig(
                List.of("TICKET_ROLE", "USER"), List.of("admin02"), List.of("APPLICANT"));
        Map<String, Object> cfg2 = respondentConfig(
                List.of("TICKET_ROLE"), List.of(), List.of("BIZ_OWNER"));
        jdbc.update(
                """
                INSERT INTO ops.survey_respondent (
                    respondent_id, name, current_respondent_version, config_json, row_version, reset_epoch, updated_at, created_at
                ) VALUES ('RSP000001', '工单申请人', 1, ?::jsonb, 1, ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.write(cfg1), epoch, t(13, 10), t(13, 10));
        jdbc.update(
                """
                INSERT INTO ops.survey_respondent (
                    respondent_id, name, current_respondent_version, config_json, row_version, reset_epoch, updated_at, created_at
                ) VALUES ('RSP000002', '业务负责人', 1, ?::jsonb, 1, ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                json.write(cfg2), epoch, t(13, 12), t(13, 12));
        jdbc.update(
                """
                INSERT INTO ops.survey_trigger (
                    trigger_id, name, survey_id, respondent_id, events, scope_mode, flow_ids,
                    delay_min, sample_pct, cooldown, status, row_version, reset_epoch, updated_at, created_at
                ) VALUES (
                    'TRG000001', '入场工单结束回访', 'SV000001', 'RSP000001', ?::jsonb, 'INCLUDE', ?::jsonb,
                    0, 100, 20, 'ENABLED', 1, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                json.write(List.of("FINISHED", "CLOSED")), json.write(List.of("FL000001")),
                epoch, t(13, 20), t(13, 20));

        insertAnswer("ANS000001", "SV000001", "TK202612290004", "apply01",
                Map.of("D1", 5, "D2", 5, "D3", 5), 100.0, "办理及时", "SUBMITTED", t(15, 0), epoch);
        insertAnswer("ANS000002", "SV000001", "TK202612290004", "admin02",
                Map.of("D1", 2, "D2", 2, "D3", 2), 40.0, "背景核查等待时间较长", "SUBMITTED", t(15, 10), epoch);
        insertAnswer("ANS000003", "SV000001", "TK202612290006", "apply01",
                Map.of("D1", 4, "D2", 5, "D3", 4), 86.67, null, "SUBMITTED", t(16, 0), epoch);
        insertAnswer("ANS000004", "SV000001", "TK202612290007", "apply01",
                Map.of(), null, null, "PENDING", null, epoch);

        jdbc.update(
                """
                INSERT INTO ops.survey_followup (
                    followup_id, answer_id, status, result, operator_id, finished_at,
                    row_version, reset_epoch, updated_at, created_at
                ) VALUES ('FU000001', 'ANS000002', 'PENDING', null, null, null, 1, ?, ?, ?)
                ON CONFLICT DO NOTHING
                """,
                epoch, t(15, 10), t(15, 10));
    }

    private static Map<String, Object> respondentConfig(
            List<String> type, List<String> userIds, List<String> ticketRoles) {
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("type", type);
        config.put("user_ids", userIds);
        config.put("group_ids", List.of());
        config.put("ticket_roles", ticketRoles);
        config.put("group_mode", null);
        config.put("exclude_handlers", true);
        return config;
    }

    private void insertAnswer(
            String id, String surveyId, String ticketNo, String respondent, Map<?, ?> scores,
            Double total, String suggestion, String status, OffsetDateTime submitted, int epoch) {
        jdbc.update(
                """
                INSERT INTO ops.survey_answer (
                    answer_id, survey_id, ticket_no, respondent_id, scores, total_score, suggestion,
                    status, submitted_at, reset_epoch, created_at, updated_at
                ) VALUES (?,?,?,?,?::jsonb,?,?,?,?,?,?,?)
                ON CONFLICT DO NOTHING
                """,
                id, surveyId, ticketNo, respondent, json.write(scores), total, suggestion, status, submitted,
                epoch, submitted == null ? t(15, 0) : submitted, submitted == null ? t(15, 0) : submitted);
    }

    private void seedTickets(int epoch) {
        mkTicket(epoch, "TK202612290001", "ENTRY", "核心系统驻场入场 - 周宁", "FL000001", "CAT000002",
                "BIZ-001", "L1", "apply01", "P000102", "PENDING_ACCEPT", 0, null, null,
                "SLA000001", t(9, 5), null, null, "2026-12-29", "2027-06-27", "核心系统驻场开发", null, "WEB");
        mkTicket(epoch, "TK202612290002", "ENTRY", "核心系统驻场入场 - 吴桐", "FL000001", "CAT000002",
                "BIZ-001", "L1", "apply01", "P000103", "PROCESSING", 0, "desk01", "desk01",
                "SLA000001", t(9, 20), t(9, 40), null, "2026-12-30", "2027-06-28", null, null, "WEB");
        mkTicket(epoch, "TK202612290003", "ENTRY", "临时人员入场 - 郑岚", "FL000002", "CAT000003",
                "BIZ-002", "L2", "admin01", "P000104", "PENDING_ACCEPT", 0, null, null,
                "SLA000002", t(10, 0), null, null, "2027-01-04", "2027-03-04", null, null, "WEB");
        mkTicket(epoch, "TK202612290004", "ENTRY", "核心系统驻场入场 - 冯川", "FL000001", "CAT000002",
                "BIZ-001", "L1", "apply01", "P000105", "FINISHED", 3, null, "admin01",
                "SLA000001", t(8, 50), t(9, 10), t(14, 30), null, null, null, null, "WEB");
        mkTicket(epoch, "TK202612290005", "ENTRY", "邮件入场申请 - 蒋黎", "FL000001", null,
                "BIZ-001", "L1", "apply01", "P000106", "PROCESSING", 1, "admin01", "desk01",
                "SLA000001", t(11, 0), t(11, 5), null, null, null, null, null, "EMAIL");
        mkTicket(epoch, "TK202612290006", "REQUEST", "账号权限申请", "FL900002", "CAT000005",
                "BIZ-002", "L2", "apply01", null, "RETURNED", 1, "desk01", null,
                null, t(10, 10), t(10, 30), null, null, null, null, "申请文档处理系统只读权限", "WEB");
        mkTicket(epoch, "TK202612290007", "REQUEST", "网络访问开通", "FL900002", null,
                "BIZ-003", "L2", "ops01", null, "CLOSED", 2, null, "admin01",
                null, t(13, 0), t(13, 30), t(15, 0), null, null, null, "开通训练平台访问", "WEB");
    }

    private void mkTicket(
            int epoch, String no, String type, String title, String flowId, String catalogId,
            String bizId, String bizLevel, String applicant, String personId, String status, int stageIndex,
            String assignee, String acceptedBy, String slaId, OffsetDateTime submitted,
            OffsetDateTime firstAccepted, OffsetDateTime finished, String planEntry, String planLeave,
            String reason, String description, String source) {
        List<Map<String, Object>> defs = "ENTRY".equals(type) ? P3Values.ENTRY_STAGES : P3Values.REQUEST_STAGES;
        List<Map<String, Object>> stages = new ArrayList<>();
        for (int i = 0; i < defs.size(); i++) {
            Map<String, Object> s = defs.get(i);
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("stage_id", no + "-S" + (i + 1));
            st.put("stage_kind", s.get("stage_kind"));
            st.put("stage_name", s.get("stage_name"));
            st.put("seq", s.get("seq"));
            st.put("round_no", 1);
            String stStatus;
            if ("FINISHED".equals(status) || "CLOSED".equals(status)) {
                stStatus = "PASSED";
            } else if (i < stageIndex) {
                stStatus = "PASSED";
            } else if (i > stageIndex) {
                stStatus = "NOT_STARTED";
            } else if ("PENDING_ACCEPT".equals(status)) {
                stStatus = "PENDING_ACCEPT";
            } else if ("RETURNED".equals(status)) {
                stStatus = "RETURNED";
            } else {
                stStatus = "PROCESSING";
            }
            st.put("status", stStatus);
            st.put("assignee_id", i == stageIndex ? assignee : null);
            st.put("candidates", P3Values.candidatesFor(String.valueOf(s.get("stage_kind"))));
            stages.add(st);
        }
        Map<String, Object> cur = stages.get(Math.min(stageIndex, stages.size() - 1));
        List<Map<String, Object>> materials = new ArrayList<>();
        if ("ENTRY".equals(type)) {
            int i = 0;
            for (Map<String, Object> mdef : P3Values.ENTRY_MATERIALS) {
                i++;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("material_id", no + "-M" + i);
                m.put("material_def_id", mdef.get("material_def_id"));
                m.put("name", mdef.get("name"));
                m.put("required", mdef.get("required"));
                m.put("required_stage", mdef.get("required_stage"));
                m.put("file_name", i <= 3 || "FINISHED".equals(status) || "CLOSED".equals(status)
                        ? mdef.get("name") + ".pdf" : null);
                materials.add(m);
            }
        }
        List<Map<String, Object>> actions = new ArrayList<>();
        actions.add(action("A01", "提交工单", applicant, null, null, submitted));
        if (firstAccepted != null) {
            actions.add(action("A05", "受理", acceptedBy == null ? "admin01" : acceptedBy,
                    stages.getFirst().get("stage_id"), null, firstAccepted));
        }
        if (finished != null) {
            actions.add(action("A10", "通过", "admin01", stages.getLast().get("stage_id"), "材料齐全", finished));
        }
        if ("CLOSED".equals(status)) {
            actions.add(action("A22", "确认关闭", applicant, null, null, t(15, 30)));
        }
        String snapshot = slaId == null ? null : slaId.replace("SLA", "SLAS");
        Map<String, Object> slaState = Map.of(
                "response", firstAccepted != null ? "DONE" : "RUNNING",
                "resolve", finished != null ? "DONE" : "RUNNING");
        OffsetDateTime closedAt = "CLOSED".equals(status) ? t(15, 30) : null;
        String closeMode = "CLOSED".equals(status) ? "APPLICANT" : null;
        jdbc.update(
                """
                INSERT INTO ops.ticket (
                    ticket_no, title, ticket_type, status, flow_id, flow_version, catalog_id, source,
                    biz_id, biz_level, urgency, created_by, applicant_id, person_id, current_stage_id,
                    sla_id, sla_snapshot_id, event_seq, submitted_at, first_accepted_at, finished_at, closed_at,
                    close_mode, plan_entry_date, plan_leave_date, reason, description,
                    stages_json, materials_json, actions_json, approvals_json, checks_json, sla_state_json,
                    row_version, reset_epoch, created_at, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, 1, ?, ?,
                    ?, ?, 'MEDIUM', ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?::jsonb, ?::jsonb, ?::jsonb, '[]'::jsonb, '[]'::jsonb, ?::jsonb,
                    1, ?, ?, ?
                ) ON CONFLICT DO NOTHING
                """,
                no,
                title,
                type,
                status,
                flowId,
                catalogId,
                source,
                bizId,
                bizLevel,
                applicant,
                applicant,
                personId,
                cur.get("stage_id"),
                slaId,
                snapshot,
                1,
                submitted,
                firstAccepted,
                finished,
                closedAt,
                closeMode,
                planEntry == null ? null : LocalDate.parse(planEntry),
                planLeave == null ? null : LocalDate.parse(planLeave),
                reason,
                description,
                json.write(stages),
                json.write(materials),
                json.write(actions),
                json.write(slaState),
                epoch,
                submitted,
                submitted);
    }

    private static Map<String, Object> action(
            String code, String name, String operator, Object stageId, String comment, OffsetDateTime at) {
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("action_code", code);
        a.put("action_name", name);
        a.put("operator_id", operator);
        a.put("stage_id", stageId);
        a.put("comment", comment);
        a.put("occurred_at", DateTimes.formatApi(at));
        return a;
    }

    private void seedSequences(int epoch) {
        Map<String, Integer> next = Map.of(
                "flow", 4,
                "sla", 5,
                "catalog", 6,
                "channel", 3,
                "survey", 3,
                "respondent", 3,
                "trigger", 2,
                "followup", 2,
                "ticket", 201);
        next.forEach((key, value) -> jdbc.update(
                """
                INSERT INTO ops.sys_sequence (seq_key, next_val, reset_epoch) VALUES (?, ?, ?)
                ON CONFLICT (seq_key) DO UPDATE SET next_val = GREATEST(ops.sys_sequence.next_val, EXCLUDED.next_val)
                """,
                key, value, epoch));
    }

    private static Map<String, Object> aclAll() {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("subject_type", "ALL");
        entry.put("subject_id", null);
        return entry;
    }

    private static OffsetDateTime t(int hour, int minute) {
        return OffsetDateTime.of(2026, 12, 29, hour, minute, 0, 0, DateTimes.TZ);
    }
}
