package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TicketService {
    private static final Set<String> SORT = Set.of("ticket_no", "submitted_at", "updated_at", "status");
    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;
    private final CatalogService catalogs;
    private final FlowService flows;

    public TicketService(JdbcTemplate jdbc, P3Json json, SeqSupport seq, CatalogService catalogs, FlowService flows) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.catalogs = catalogs;
        this.flows = flows;
    }

    public Map<String, Object> list(
            UserPrincipal user, String view, String keyword, String ticketType, String status, String bizId,
            Integer page, Integer pageSize, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SORT, "ticket_no", "asc");
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.ticket WHERE deleted = false AND flow_id IS NOT NULL");
        List<Map<String, Object>> filtered = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> rec = asRec(row);
            if (view != null && !view.isBlank()) {
                if (!Set.of("TODO", "MINE", "ALL").contains(view)) {
                    P3Values.invalid("view", "视图取值不在允许范围内");
                }
                if ("MINE".equals(view)
                        && !user.userId().equals(row.get("applicant_id"))
                        && !user.userId().equals(row.get("created_by"))) {
                    continue;
                }
                if ("TODO".equals(view)) {
                    List<String> acts = allowed(rec, user);
                    if (acts.stream().noneMatch(a -> Set.of("A05", "A07", "A09", "A12", "A14").contains(a))) {
                        continue;
                    }
                }
            }
            if (!user.hasAnyRole("R1", "R2", "R3", "R4", "R5", "R6") && !"MINE".equals(view)
                    && !user.userId().equals(row.get("applicant_id"))
                    && !user.userId().equals(row.get("created_by"))) {
                continue;
            }
            if (keyword != null && !keyword.isBlank()) {
                String k = keyword.trim().toLowerCase();
                String personName = P3Values.personName((String) row.get("person_id"));
                if (!List.of(row.get("ticket_no"), row.get("title"), personName == null ? "" : personName).stream()
                        .anyMatch(s -> String.valueOf(s).toLowerCase().contains(k))) {
                    continue;
                }
            }
            if (ticketType != null && !ticketType.isBlank()
                    && !List.of(ticketType.split(",")).contains(String.valueOf(row.get("ticket_type")))) {
                continue;
            }
            if (status != null && !status.isBlank()
                    && !List.of(status.split(",")).contains(String.valueOf(row.get("status")))) {
                continue;
            }
            if (bizId != null && !bizId.isBlank()
                    && !List.of(bizId.split(",")).contains(String.valueOf(row.get("biz_id")))) {
                continue;
            }
            filtered.add(ticketRow(rec));
        }
        filtered.sort((a, b) -> {
            String as = String.valueOf(a.get(ss.field()) == null ? "" : a.get(ss.field()));
            String bs = String.valueOf(b.get(ss.field()) == null ? "" : b.get(ss.field()));
            int cmp = as.compareTo(bs);
            return "desc".equals(ss.dir()) ? -cmp : cmp;
        });
        int from = Math.min((p - 1) * size, filtered.size());
        int to = Math.min(from + size, filtered.size());
        return PageSupport.pageData(filtered.subList(from, to), filtered.size(), p, size);
    }

    public Map<String, Object> get(String no, UserPrincipal user) {
        return detail(asRec(require(no)), user);
    }

    public Map<String, Object> precheck(Map<String, Object> body) {
        List<Map<String, Object>> errors = new ArrayList<>();
        if (!Set.of("ENTRY", "INCIDENT", "REQUEST").contains(String.valueOf(body.get("ticket_type")))) {
            errors.add(Map.of("code", "VALIDATION_FAILED", "field", "ticket_type", "msg", "工单类型不正确"));
        }
        if (body.get("biz_id") == null) {
            errors.add(Map.of("code", "VALIDATION_FAILED", "field", "biz_id", "msg", "请选择业务系统"));
        }
        if ("ENTRY".equals(body.get("ticket_type")) && body.get("person_id") == null) {
            errors.add(Map.of("code", "VALIDATION_FAILED", "field", "person_id", "msg", "入场工单须选择人员档案"));
        }
        Map<String, Object> sla = null;
        if (body.get("catalog_id") != null) {
            List<Map<String, Object>> cats = jdbc.queryForList(
                    "SELECT * FROM ops.svc_catalog WHERE catalog_id = ? AND deleted = false", body.get("catalog_id"));
            if (!cats.isEmpty() && cats.getFirst().get("sla_id") != null) {
                List<Map<String, Object>> slas = jdbc.queryForList(
                        "SELECT sla_id, sla_name FROM ops.sla_policy WHERE sla_id = ? AND deleted = false",
                        cats.getFirst().get("sla_id"));
                if (!slas.isEmpty()) {
                    sla = Map.of("sla_id", slas.getFirst().get("sla_id"), "sla_name", slas.getFirst().get("sla_name"));
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pass", errors.isEmpty());
        out.put("errors", errors);
        out.put("sla", sla);
        return out;
    }

    @Transactional
    public Map<String, Object> create(Map<String, Object> body, UserPrincipal user) {
        String ticketType = P3Values.text(body.get("ticket_type"));
        if (!Set.of("ENTRY", "INCIDENT", "REQUEST").contains(ticketType)) {
            P3Values.invalid("ticket_type", "工单类型须为 ENTRY、INCIDENT 或 REQUEST");
        }
        String bizId = P3Values.text(body.get("biz_id"));
        List<Map<String, Object>> bizRows = jdbc.queryForList(
                "SELECT * FROM ops.cmdb_biz WHERE biz_id = ? AND deleted = false", bizId);
        if (bizId == null || bizRows.isEmpty()) {
            P3Values.invalid("biz_id", "业务系统不存在");
        }
        Map<String, Object> cat = null;
        if (body.get("catalog_id") != null) {
            List<Map<String, Object>> cats = jdbc.queryForList(
                    "SELECT * FROM ops.svc_catalog WHERE catalog_id = ? AND deleted = false", body.get("catalog_id"));
            if (cats.isEmpty()) {
                P3Values.invalid("catalog_id", "服务目录不存在");
            }
            cat = cats.getFirst();
            if (!"ONLINE".equals(cat.get("status"))) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "服务项已下架，不能提单");
            }
            if (!catalogs.visible(cat, user)) {
                throw new ApiException(ErrorCode.FORBIDDEN, "您没有该服务项的申请权限");
            }
        }
        String flowId = cat != null ? (String) cat.get("flow_id") : P3Values.text(body.get("flow_id"));
        Map<String, Object> flow;
        try {
            flow = flows.require(flowId);
        } catch (ApiException ex) {
            P3Values.invalid("flow_id", "未指定流程或流程不存在");
            return Map.of();
        }
        if (!"PUBLISHED".equals(flow.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "流程未发布，不能提单");
        }
        if (!ticketType.equals(flow.get("flow_type"))) {
            P3Values.invalid("flow_id", "流程类型与工单类型不一致");
        }
        String personId = P3Values.text(body.get("person_id"));
        String planEntry = body.get("plan_entry_date") == null ? null : String.valueOf(body.get("plan_entry_date"));
        String planLeave = body.get("plan_leave_date") == null ? null : String.valueOf(body.get("plan_leave_date"));
        if ("ENTRY".equals(ticketType)) {
            if (!P3Values.knownPerson(personId)) {
                P3Values.invalid("person_id", "入场工单须选择有效的人员档案");
            }
            if (planEntry == null || planLeave == null) {
                P3Values.invalid("plan_entry_date", "入场工单须填写计划入场日与计划离场日");
            }
            if (planLeave.compareTo(planEntry) <= 0) {
                P3Values.invalid("plan_leave_date", "计划离场日须晚于计划入场日");
            }
        } else if (P3Values.text(body.get("title")) == null || P3Values.text(body.get("title")).isBlank()) {
            P3Values.invalid("title", "请填写标题");
        }
        if (body.get("urgency") != null
                && !Set.of("LOW", "MEDIUM", "HIGH", "CRITICAL").contains(String.valueOf(body.get("urgency")))) {
            P3Values.invalid("urgency", "紧急程度取值不正确");
        }
        String applicant = body.get("applicant_id") == null ? user.userId() : String.valueOf(body.get("applicant_id"));
        String slaId = null;
        if (cat != null && cat.get("sla_id") != null) {
            slaId = (String) cat.get("sla_id");
        } else {
            List<Map<String, Object>> slas = jdbc.queryForList(
                    "SELECT * FROM ops.sla_policy WHERE status = 'ENABLED' AND deleted = false");
            for (Map<String, Object> s : slas) {
                if (json.stringList(s.get("flow_ids")).contains(flowId)) {
                    slaId = (String) s.get("sla_id");
                    break;
                }
            }
        }
        OffsetDateTime now = DateTimes.now();
        String day = now.format(DateTimeFormatter.BASIC_ISO_DATE).substring(0, 8);
        long n = seq.next("ticket");
        String no = "TK" + day + String.format("%04d", n);
        String personName = P3Values.personName(personId);
        String title = P3Values.text(body.get("title"));
        if (title == null || title.isBlank()) {
            String base = cat != null ? (String) cat.get("name") : (String) flow.get("flow_name");
            title = base + (personName == null ? "" : " - " + personName);
        }
        List<Map<String, Object>> stageDefs = json.mapList(flow.get("stages_json"));
        List<Map<String, Object>> stages = buildStages(no, stageDefs, "PENDING_ACCEPT", 0, null, 1);
        List<Map<String, Object>> materials = new ArrayList<>();
        if ("ENTRY".equals(ticketType)) {
            int i = 0;
            for (Map<String, Object> mdef : P3Values.ENTRY_MATERIALS) {
                i++;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("material_id", no + "-M" + i);
                m.put("material_def_id", mdef.get("material_def_id"));
                m.put("name", mdef.get("name"));
                m.put("required", mdef.get("required"));
                m.put("required_stage", mdef.get("required_stage"));
                m.put("file_name", i <= 3 ? mdef.get("name") + ".pdf" : null);
                materials.add(m);
            }
        }
        List<Map<String, Object>> actions = new ArrayList<>();
        Map<String, Object> submitAction = new LinkedHashMap<>();
        submitAction.put("action_code", "A01");
        submitAction.put("action_name", "提交工单");
        submitAction.put("operator_id", user.userId());
        submitAction.put("stage_id", null);
        submitAction.put("comment", null);
        submitAction.put("occurred_at", DateTimes.formatApi(now));
        actions.add(submitAction);
        String snapshot = slaId == null ? null : slaId.replace("SLA", "SLAS");
        jdbc.update(
                """
                INSERT INTO ops.ticket (
                    ticket_no, title, ticket_type, status, flow_id, flow_version, catalog_id, source,
                    biz_id, biz_level, urgency, created_by, applicant_id, person_id, current_stage_id,
                    sla_id, sla_snapshot_id, event_seq, submitted_at, plan_entry_date, plan_leave_date,
                    reason, description, stages_json, materials_json, actions_json, approvals_json, checks_json,
                    sla_state_json, reset_epoch, updated_by, created_at, updated_at
                ) VALUES (?,?,?,'PENDING_ACCEPT',?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?::jsonb,?::jsonb,?::jsonb,'[]'::jsonb,'[]'::jsonb,?::jsonb,?,?,?,?)
                """,
                no, title, ticketType, flowId, flow.get("current_flow_version"),
                cat == null ? null : cat.get("catalog_id"), "WEB",
                bizId, bizRows.getFirst().get("biz_level"),
                body.get("urgency") == null ? "MEDIUM" : body.get("urgency"),
                user.userId(), applicant, personId, stages.getFirst().get("stage_id"),
                slaId, snapshot, now,
                planEntry == null ? null : LocalDate.parse(planEntry),
                planLeave == null ? null : LocalDate.parse(planLeave),
                body.get("reason"), body.get("description"),
                json.write(stages), json.write(materials), json.write(actions),
                json.write(Map.of("response", "RUNNING", "resolve", "RUNNING")),
                user.resetEpoch(), user.userId(), now, now);
        return Map.of("ticket_no", no, "status", "PENDING_ACCEPT", "row_version", 1);
    }

    public List<Map<String, Object>> transferCandidates(String no, UserPrincipal user) {
        Map<String, Object> rec = asRec(require(no));
        Map<String, Object> stage = currentStage(rec);
        List<String> pool = stage == null ? List.of() : json.stringList(stage.get("candidates"));
        LinkedHashMap<String, Boolean> idMap = new LinkedHashMap<>();
        for (String uid : pool) {
            idMap.put(uid, true);
        }
        for (String uid : List.of("admin01", "desk01", "ops01", "ops03")) {
            idMap.put(uid, true);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (String uid : idMap.keySet()) {
            List<Map<String, Object>> users = jdbc.queryForList(
                    "SELECT user_id, status FROM ops.sys_user WHERE user_id = ? AND deleted = false", uid);
            if (users.isEmpty() || !"ACTIVE".equals(users.getFirst().get("status"))) {
                continue;
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("user_id", uid);
            m.put("name", nameOf(uid));
            m.put("avoided", avoided((Map<String, Object>) rec.get("ticket"), uid));
            m.put("current", stage != null && uid.equals(stage.get("assignee_id")));
            out.add(m);
        }
        return out;
    }

    @Transactional
    public Map<String, Object> accept(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "accept");
    }

    @Transactional
    public Map<String, Object> approve(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "approve");
    }

    @Transactional
    public Map<String, Object> returnTicket(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "return");
    }

    @Transactional
    public Map<String, Object> resubmit(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "resubmit");
    }

    @Transactional
    public Map<String, Object> suspend(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "suspend");
    }

    @Transactional
    public Map<String, Object> resume(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "resume");
    }

    @Transactional
    public Map<String, Object> transfer(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "transfer");
    }

    @Transactional
    public Map<String, Object> withdraw(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "withdraw");
    }

    @Transactional
    public Map<String, Object> abandon(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "abandon");
    }

    @Transactional
    public Map<String, Object> terminate(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "terminate");
    }

    @Transactional
    public Map<String, Object> close(String no, Map<String, Object> body, UserPrincipal user) {
        return act(no, body, user, "close");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> act(String no, Map<String, Object> body, UserPrincipal user, String act) {
        Map<String, Object> row = requireForUpdate(no);
        Map<String, Object> rec = asRec(row);
        Map<String, Object> t = (Map<String, Object>) rec.get("ticket");
        List<Map<String, Object>> stages = (List<Map<String, Object>>) rec.get("stages");
        List<Map<String, Object>> actions = (List<Map<String, Object>>) rec.get("actions");
        List<Map<String, Object>> approvals = (List<Map<String, Object>>) rec.get("approvals");
        if (!P3Values.isInt(body.get("row_version"))) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        if (P3Values.asInt(body.get("row_version")) != ((Number) t.get("row_version")).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT, "该事项已被他人处理，当前状态已变化");
        }
        if (P3Values.TERMINAL.contains(String.valueOf(t.get("status")))) {
            String label = switch (String.valueOf(t.get("status"))) {
                case "CLOSED" -> "关闭";
                case "WITHDRAWN" -> "撤回";
                default -> "终止";
            };
            throw new ApiException(ErrorCode.STATE_CONFLICT, "工单已" + label + "，不能再操作");
        }
        Map<String, Object> stage = currentStage(rec);
        List<String> acts = allowed(rec, user);
        Runnable need = () -> {
            List<String> codes = switch (act) {
                case "accept" -> List.of("A05", "A07");
                case "approve" -> List.of("A09");
                case "return" -> List.of("A12");
                case "suspend" -> List.of("A13");
                case "resume" -> List.of("A14");
                case "transfer" -> List.of("A19", "A20");
                case "withdraw" -> List.of("A06");
                case "abandon" -> List.of("A15");
                case "terminate" -> List.of("A21");
                default -> List.of();
            };
            if (codes.stream().anyMatch(acts::contains)) {
                return;
            }
            if (avoided(t, user.userId()) && Set.of("accept", "approve", "return", "suspend").contains(act)) {
                throw new ApiException(ErrorCode.FORBIDDEN, "不能审批与自己相关的工单");
            }
            if ("FINISHED".equals(t.get("status")) && !"close".equals(act)) {
                throw new ApiException(ErrorCode.STATE_CONFLICT, "工单已结束，只能确认关闭");
            }
            throw new ApiException(ErrorCode.FORBIDDEN, "您不是当前阶段的处理人");
        };
        OffsetDateTime now = DateTimes.now();
        String nowIso = DateTimes.formatApi(now);
        int idx = stage == null ? -1 : stages.indexOf(stage);
        switch (act) {
            case "accept" -> {
                need.run();
                if ("PENDING_ACCEPT".equals(t.get("status"))) {
                    t.put("status", "PROCESSING");
                    if (t.get("first_accepted_at") == null) {
                        t.put("first_accepted_at", nowIso);
                    }
                }
                stage.put("status", "PROCESSING");
                stage.put("assignee_id", user.userId());
                logAction(actions, t, acts.contains("A07") ? "A07" : "A05", "受理", user, null, nowIso);
            }
            case "approve" -> {
                need.run();
                stage.put("status", "PASSED");
                Map<String, Object> approval = new LinkedHashMap<>();
                approval.put("stage_id", stage.get("stage_id"));
                approval.put("user_id", user.userId());
                approval.put("decision", "APPROVED");
                approval.put("round_no", stage.get("round_no"));
                approval.put("comment", body.get("comment"));
                approval.put("decided_at", nowIso);
                approvals.add(approval);
                Map<String, Object> next = idx >= 0 && idx + 1 < stages.size() ? stages.get(idx + 1) : null;
                if (next != null
                        && ("ENTRY".equals(t.get("ticket_type"))
                                || !"APPLICANT_CLOSE".equals(next.get("stage_kind")))) {
                    next.put("status", "PENDING_ACCEPT");
                    next.put("assignee_id", null);
                    t.put("current_stage_id", next.get("stage_id"));
                    logAction(actions, t, "A09", "通过", user, body.get("comment") == null ? null : String.valueOf(body.get("comment")), nowIso);
                } else {
                    if (next != null) {
                        next.put("status", "PENDING_ACCEPT");
                        t.put("current_stage_id", next.get("stage_id"));
                    }
                    t.put("status", "FINISHED");
                    t.put("finished_at", nowIso);
                    Object comment = body.get("comment") != null ? body.get("comment") : body.get("result");
                    logAction(actions, t, "A10", "通过", user, comment == null ? null : String.valueOf(comment), nowIso);
                }
            }
            case "return" -> {
                need.run();
                String reason = P3Values.text(body.get("reason"));
                if (reason == null || reason.length() < 5 || reason.length() > 200) {
                    P3Values.invalid("reason", "退回原因须为 5–200 字");
                }
                t.put("status", "RETURNED");
                stage.put("status", "RETURNED");
                Map<String, Object> approval = new LinkedHashMap<>();
                approval.put("stage_id", stage.get("stage_id"));
                approval.put("user_id", user.userId());
                approval.put("decision", "RETURNED");
                approval.put("round_no", stage.get("round_no"));
                approval.put("comment", reason);
                approval.put("decided_at", nowIso);
                approvals.add(approval);
                logAction(actions, t, "A12", "退回", user, reason, nowIso);
            }
            case "resubmit" -> {
                if (!"RETURNED".equals(t.get("status"))) {
                    throw new ApiException(ErrorCode.STATE_CONFLICT, "当前状态不允许此操作");
                }
                if (!user.userId().equals(t.get("applicant_id")) && !user.userId().equals(t.get("created_by"))) {
                    throw new ApiException(ErrorCode.FORBIDDEN);
                }
                t.put("status", "PENDING_ACCEPT");
                for (Map<String, Object> s : stages) {
                    int round = s.get("round_no") == null ? 1 : ((Number) s.get("round_no")).intValue();
                    s.put("round_no", round + 1);
                    s.put("status", "NOT_STARTED");
                    s.put("assignee_id", null);
                }
                Map<String, Object> first = stages.getFirst();
                first.put("status", "PENDING_ACCEPT");
                t.put("current_stage_id", first.get("stage_id"));
                logAction(actions, t, "A16", "重新提交", user,
                        body.get("comment") == null ? null : String.valueOf(body.get("comment")), nowIso);
            }
            case "suspend" -> {
                need.run();
                String reason = P3Values.text(body.get("reason"));
                if (reason == null || reason.isBlank()) {
                    P3Values.invalid("reason", "请填写挂起原因");
                }
                t.put("status", "SUSPENDED");
                t.put("suspended_by", user.userId());
                logAction(actions, t, "A13", "挂起", user, reason, nowIso);
            }
            case "resume" -> {
                need.run();
                t.put("status", "PROCESSING");
                t.put("suspended_by", null);
                logAction(actions, t, "A14", "恢复", user, null, nowIso);
            }
            case "transfer" -> {
                need.run();
                String reason = P3Values.text(body.get("reason"));
                if (reason == null || reason.length() < 5 || reason.length() > 200) {
                    P3Values.invalid("reason", "改派原因须为 5–200 字");
                }
                String target = P3Values.text(body.get("target_user_id"));
                List<Map<String, Object>> users = jdbc.queryForList(
                        "SELECT * FROM ops.sys_user WHERE user_id = ? AND deleted = false", target);
                if (target == null || users.isEmpty() || !"ACTIVE".equals(users.getFirst().get("status"))) {
                    P3Values.invalid("target_user_id", "目标处理人不存在或已停用");
                }
                if (avoided(t, target)) {
                    throw new ApiException(ErrorCode.FORBIDDEN, "目标处理人与该工单相关，按回避规则不能改派");
                }
                Object from = stage.get("assignee_id");
                stage.put("assignee_id", target);
                List<String> candidates = json.stringList(stage.get("candidates"));
                if (!candidates.contains(target)) {
                    candidates = new ArrayList<>(candidates);
                    candidates.add(target);
                    stage.put("candidates", candidates);
                }
                String comment = (from == null ? "" : nameOf(String.valueOf(from)) + " → ") + nameOf(target) + "：" + reason;
                logAction(actions, t, "PENDING_ACCEPT".equals(t.get("status")) ? "A19" : "A20", "改派", user, comment, nowIso);
            }
            case "withdraw" -> {
                need.run();
                t.put("status", "WITHDRAWN");
                logAction(actions, t, "A06", "撤回", user, null, nowIso);
            }
            case "abandon" -> {
                need.run();
                t.put("status", "TERMINATED");
                logAction(actions, t, "A15", "放弃办理", user, null, nowIso);
            }
            case "terminate" -> {
                need.run();
                t.put("status", "TERMINATED");
                logAction(actions, t, "A21", "终止", user,
                        body.get("reason") == null ? null : String.valueOf(body.get("reason")), nowIso);
            }
            case "close" -> {
                if (!"FINISHED".equals(t.get("status"))) {
                    throw new ApiException(ErrorCode.STATE_CONFLICT, "当前状态不允许此操作");
                }
                if (!user.userId().equals(t.get("applicant_id"))) {
                    throw new ApiException(ErrorCode.FORBIDDEN, "仅申请人可确认关闭");
                }
                t.put("status", "CLOSED");
                t.put("closed_at", nowIso);
                t.put("close_mode", "APPLICANT");
                logAction(actions, t, "A22", "确认关闭", user, null, nowIso);
            }
            default -> throw new ApiException(ErrorCode.NOT_FOUND);
        }
        int rv = ((Number) t.get("row_version")).intValue();
        t.put("row_version", rv + 1);
        t.put("updated_at", nowIso);
        save(rec, user, now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ticket_no", t.get("ticket_no"));
        out.put("status", t.get("status"));
        out.put("current_stage_id", t.get("current_stage_id"));
        out.put("stage_status", stage == null ? null : stage.get("status"));
        out.put("row_version", rv + 1);
        return out;
    }

    private void save(Map<String, Object> rec, UserPrincipal user, OffsetDateTime now) {
        @SuppressWarnings("unchecked")
        Map<String, Object> t = (Map<String, Object>) rec.get("ticket");
        jdbc.update(
                """
                UPDATE ops.ticket SET
                    status = ?, current_stage_id = ?, first_accepted_at = COALESCE(?::timestamptz, first_accepted_at),
                    finished_at = COALESCE(?::timestamptz, finished_at),
                    closed_at = COALESCE(?::timestamptz, closed_at),
                    close_mode = COALESCE(?, close_mode),
                    suspended_by = ?,
                    event_seq = ?,
                    stages_json = ?::jsonb,
                    actions_json = ?::jsonb,
                    approvals_json = ?::jsonb,
                    updated_by = ?, updated_at = ?, row_version = ?
                WHERE ticket_no = ? AND deleted = false
                """,
                t.get("status"),
                t.get("current_stage_id"),
                parseIso(t.get("first_accepted_at")),
                parseIso(t.get("finished_at")),
                parseIso(t.get("closed_at")),
                t.get("close_mode"),
                t.get("suspended_by"),
                t.get("event_seq"),
                json.write(rec.get("stages")),
                json.write(rec.get("actions")),
                json.write(rec.get("approvals")),
                user.userId(),
                now,
                t.get("row_version"),
                t.get("ticket_no"));
    }

    private Object parseIso(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof String s && !s.isBlank()) {
            return OffsetDateTime.parse(s);
        }
        return value;
    }

    private void logAction(
            List<Map<String, Object>> actions,
            Map<String, Object> t,
            String code,
            String name,
            UserPrincipal user,
            String comment,
            String nowIso) {
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("action_code", code);
        a.put("action_name", name);
        a.put("operator_id", user.userId());
        a.put("stage_id", t.get("current_stage_id"));
        a.put("comment", comment);
        a.put("occurred_at", nowIso);
        actions.add(a);
        t.put("event_seq", ((Number) t.get("event_seq")).intValue() + 1);
    }

    private List<Map<String, Object>> buildStages(
            String no, List<Map<String, Object>> defs, String status, int idx, String assignee, int round) {
        List<Map<String, Object>> stages = new ArrayList<>();
        for (int i = 0; i < defs.size(); i++) {
            Map<String, Object> s = defs.get(i);
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("stage_id", no + "-S" + (i + 1));
            st.put("stage_kind", s.get("stage_kind"));
            st.put("stage_name", s.get("stage_name"));
            st.put("seq", s.get("seq"));
            st.put("round_no", round);
            String stStatus;
            if ("FINISHED".equals(status) || "CLOSED".equals(status)) {
                stStatus = "PASSED";
            } else if (i < idx) {
                stStatus = "PASSED";
            } else if (i > idx) {
                stStatus = "NOT_STARTED";
            } else if ("PENDING_ACCEPT".equals(status)) {
                stStatus = "PENDING_ACCEPT";
            } else if ("RETURNED".equals(status)) {
                stStatus = "RETURNED";
            } else {
                stStatus = "PROCESSING";
            }
            st.put("status", stStatus);
            st.put("assignee_id", i == idx ? assignee : null);
            st.put("candidates", P3Values.candidatesFor(String.valueOf(s.get("stage_kind"))));
            stages.add(st);
        }
        return stages;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> asRec(Map<String, Object> row) {
        Map<String, Object> ticket = new LinkedHashMap<>(row);
        ticket.put("submitted_at", DateTimes.formatApi(row.get("submitted_at")));
        ticket.put("first_accepted_at", DateTimes.formatApi(row.get("first_accepted_at")));
        ticket.put("finished_at", DateTimes.formatApi(row.get("finished_at")));
        ticket.put("closed_at", DateTimes.formatApi(row.get("closed_at")));
        ticket.put("updated_at", DateTimes.formatApi(row.get("updated_at")));
        ticket.put("plan_entry_date", row.get("plan_entry_date") == null ? null : String.valueOf(row.get("plan_entry_date")));
        ticket.put("plan_leave_date", row.get("plan_leave_date") == null ? null : String.valueOf(row.get("plan_leave_date")));
        ticket.put("sla_state", row.get("sla_state_json") == null
                ? Map.of("response", "RUNNING", "resolve", "RUNNING")
                : json.map(row.get("sla_state_json")));
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("ticket", ticket);
        rec.put("stages", json.mapList(row.get("stages_json")));
        rec.put("materials", json.mapList(row.get("materials_json")));
        rec.put("actions", json.mapList(row.get("actions_json")));
        rec.put("approvals", json.mapList(row.get("approvals_json")));
        rec.put("checks", json.mapList(row.get("checks_json")));
        return rec;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> ticketRow(Map<String, Object> rec) {
        Map<String, Object> t = new LinkedHashMap<>((Map<String, Object>) rec.get("ticket"));
        Map<String, Object> stage = currentStage(rec);
        t.put("biz_name", bizName((String) t.get("biz_id")));
        t.put("applicant_name", nameOf((String) t.get("applicant_id")));
        t.put("person_name", P3Values.personName((String) t.get("person_id")));
        t.put("current_stage_name", stage == null ? null : stage.get("stage_name"));
        t.put("assignee_id", stage == null ? null : stage.get("assignee_id"));
        t.put("assignee_name", stage == null || stage.get("assignee_id") == null ? null : nameOf(String.valueOf(stage.get("assignee_id"))));
        return t;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> detail(Map<String, Object> rec, UserPrincipal user) {
        Map<String, Object> t = ticketRow(rec);
        String flowName = jdbc.query(
                "SELECT flow_name FROM ops.flow_def WHERE flow_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null, t.get("flow_id"));
        String catalogName = t.get("catalog_id") == null ? null : jdbc.query(
                "SELECT name FROM ops.svc_catalog WHERE catalog_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null, t.get("catalog_id"));
        String slaName = t.get("sla_id") == null ? null : jdbc.query(
                "SELECT sla_name FROM ops.sla_policy WHERE sla_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null, t.get("sla_id"));
        t.put("flow_name", flowName);
        t.put("catalog_name", catalogName);
        t.put("sla_name", slaName);
        List<Map<String, Object>> stages = new ArrayList<>();
        for (Map<String, Object> s : (List<Map<String, Object>>) rec.get("stages")) {
            Map<String, Object> m = new LinkedHashMap<>(s);
            m.put("assignee_name", s.get("assignee_id") == null ? null : nameOf(String.valueOf(s.get("assignee_id"))));
            List<String> names = new ArrayList<>();
            for (String uid : json.stringList(s.get("candidates"))) {
                names.add(nameOf(uid));
            }
            m.put("candidate_names", names);
            stages.add(m);
        }
        List<Map<String, Object>> acts = new ArrayList<>();
        for (Map<String, Object> a : (List<Map<String, Object>>) rec.get("actions")) {
            Map<String, Object> m = new LinkedHashMap<>(a);
            m.put("operator_name", nameOf((String) a.get("operator_id")));
            acts.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ticket", t);
        out.put("stages", stages);
        out.put("approvals", rec.get("approvals"));
        out.put("materials", rec.get("materials"));
        out.put("checks", rec.get("checks"));
        out.put("timers", List.of());
        out.put("actions", acts);
        out.put("allowed_actions", allowed(rec, user));
        boolean hit = avoided((Map<String, Object>) rec.get("ticket"), user.userId());
        Map<String, Object> avoidance = new LinkedHashMap<>();
        avoidance.put("hit", hit);
        avoidance.put("message", hit ? "不能审批与自己相关的工单" : null);
        out.put("avoidance", avoidance);
        return out;
    }

    @SuppressWarnings("unchecked")
    private List<String> allowed(Map<String, Object> rec, UserPrincipal user) {
        Map<String, Object> t = (Map<String, Object>) rec.get("ticket");
        Map<String, Object> stage = currentStage(rec);
        List<String> out = new ArrayList<>();
        boolean r1 = user.hasAnyRole("R1");
        String uid = user.userId();
        boolean avoid = avoided(t, uid);
        boolean candidate = stage != null && (json.stringList(stage.get("candidates")).contains(uid) || r1);
        boolean handler = stage != null && (uid.equals(stage.get("assignee_id")) || (r1 && stage.get("assignee_id") == null));
        String status = String.valueOf(t.get("status"));
        if ("PENDING_ACCEPT".equals(status)) {
            if (candidate && !avoid) {
                out.add("A05");
            }
            if ((uid.equals(t.get("applicant_id")) || uid.equals(t.get("created_by"))) && t.get("first_accepted_at") == null) {
                out.add("A06");
            }
            if (r1) {
                out.add("A19");
            }
        } else if ("PROCESSING".equals(status)) {
            boolean nextPending = stage != null && "PENDING_ACCEPT".equals(stage.get("status"));
            if (nextPending && candidate && !avoid) {
                out.add("A07");
            }
            if (!nextPending && handler && !avoid) {
                out.add("A09");
                out.add("A12");
                out.add("A13");
            }
            if (r1 || (handler && !avoid)) {
                out.add("A20");
            }
        } else if ("SUSPENDED".equals(status)) {
            if (r1 || uid.equals(t.get("suspended_by"))) {
                out.add("A14");
            }
        } else if ("RETURNED".equals(status)) {
            if (uid.equals(t.get("applicant_id")) || uid.equals(t.get("created_by"))) {
                out.add("A16");
                out.add("A15");
            }
        } else if ("FINISHED".equals(status)) {
            if (uid.equals(t.get("applicant_id"))) {
                out.add("A22");
            }
        }
        if (r1 && Set.of("PENDING_ACCEPT", "PROCESSING", "SUSPENDED", "RETURNED").contains(status)) {
            out.add("A21");
        }
        return out;
    }

    private boolean avoided(Map<String, Object> t, String uid) {
        if ("INCIDENT".equals(t.get("ticket_type"))) {
            return false;
        }
        if (uid.equals(t.get("applicant_id")) || uid.equals(t.get("created_by"))) {
            return true;
        }
        String personId = (String) t.get("person_id");
        return personId != null && Objects.equals(P3Values.PERSON_ACCOUNT.get(personId), uid);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> currentStage(Map<String, Object> rec) {
        Map<String, Object> t = (Map<String, Object>) rec.get("ticket");
        String cur = (String) t.get("current_stage_id");
        for (Map<String, Object> s : (List<Map<String, Object>>) rec.get("stages")) {
            if (Objects.equals(cur, s.get("stage_id"))) {
                return s;
            }
        }
        return null;
    }

    private Map<String, Object> require(String no) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.ticket WHERE ticket_no = ? AND deleted = false", no);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> requireForUpdate(String no) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.ticket WHERE ticket_no = ? AND deleted = false FOR UPDATE", no);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private String nameOf(String userId) {
        if (userId == null) {
            return null;
        }
        if (P3Values.EXTRA_NAMES.containsKey(userId)) {
            return P3Values.EXTRA_NAMES.get(userId);
        }
        return jdbc.query(
                """
                SELECT p.name FROM ops.sys_user u
                JOIN ops.cmdb_person p ON p.person_id = u.person_id
                WHERE u.user_id = ? AND u.deleted = false
                """,
                rs -> rs.next() ? rs.getString(1) : userId,
                userId);
    }

    private String bizName(String bizId) {
        if (bizId == null) {
            return null;
        }
        return jdbc.query(
                "SELECT biz_name FROM ops.cmdb_biz WHERE biz_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null,
                bizId);
    }
}
