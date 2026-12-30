package com.centralops.ticket;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SurveyService {
    private static final Set<String> SURVEY_SORT = Set.of("survey_id", "name", "priority", "updated_at");
    private static final Set<String> TRIGGER_SORT = Set.of("trigger_id", "name", "updated_at");
    private static final Set<String> RESP_SORT = Set.of("respondent_id", "name", "updated_at");
    private static final Set<String> FOLLOW_SORT = Set.of("followup_id", "updated_at", "status");

    private final JdbcTemplate jdbc;
    private final P3Json json;
    private final SeqSupport seq;
    private final AuditService audits;

    public SurveyService(JdbcTemplate jdbc, P3Json json, SeqSupport seq, AuditService audits) {
        this.jdbc = jdbc;
        this.json = json;
        this.seq = seq;
        this.audits = audits;
    }

    public Map<String, Object> pendingForUser(UserPrincipal user) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT a.*, s.name AS survey_name, s.scale, s.dimensions, s.suggest_show, s.suggest_required_low
                FROM ops.survey_answer a
                JOIN ops.survey s ON s.survey_id = a.survey_id AND s.deleted = false
                WHERE a.deleted = false AND a.status = 'PENDING' AND a.respondent_id = ?
                ORDER BY a.created_at DESC, a.answer_id
                """,
                user.userId());
        List<Map<String, Object>> items = rows.stream().map(this::pendingOut).toList();
        return PageSupport.pageData(items, items.size(), 1, Math.max(items.size(), 1));
    }

    @Transactional
    public Map<String, Object> submitAnswer(
            String id, Map<String, Object> body, UserPrincipal user, HttpServletRequest request) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT a.*, s.scale, s.dimensions, s.suggest_show, s.suggest_required_low, s.name AS survey_name
                FROM ops.survey_answer a
                JOIN ops.survey s ON s.survey_id = a.survey_id AND s.deleted = false
                WHERE a.deleted = false AND (a.answer_id = ? OR (a.survey_id = ? AND a.respondent_id = ? AND a.status = 'PENDING'))
                ORDER BY CASE WHEN a.answer_id = ? THEN 0 ELSE 1 END, a.created_at
                LIMIT 1
                """,
                id,
                id,
                user.userId(),
                id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        Map<String, Object> answer = rows.getFirst();
        if (!user.userId().equals(answer.get("respondent_id"))) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
        if (!"PENDING".equals(answer.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        Object scoresRaw = body.get("scores");
        if (!(scoresRaw instanceof Map<?, ?> scoreMap) || scoreMap.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "scores", "须提交三维评分");
        }
        List<Map<String, Object>> dims = json.mapList(answer.get("dimensions"));
        int scale = answer.get("scale") == null ? 5 : ((Number) answer.get("scale")).intValue();
        Map<String, Object> scores = new LinkedHashMap<>();
        List<Double> values = new ArrayList<>();
        for (Map<String, Object> dim : dims) {
            String dimId = String.valueOf(dim.get("dim_id"));
            Object raw = scoreMap.get(dimId);
            if (raw == null) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, dimId, "缺少维度评分");
            }
            int score;
            try {
                score = raw instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(raw));
            } catch (NumberFormatException ex) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, dimId, "评分须为整数");
            }
            if (score < 1 || score > scale) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, dimId, "评分须在 1～" + scale + " 之间");
            }
            scores.put(dimId, score);
            values.add((double) score);
        }
        if (scores.size() < 3) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "scores", "须提交三维评分");
        }
        String suggestion = body.get("suggestion") == null ? null : String.valueOf(body.get("suggestion")).trim();
        if (suggestion != null && suggestion.isBlank()) {
            suggestion = null;
        }
        double avg = values.stream().mapToDouble(Double::doubleValue).average().orElse(0);
        double score100 = Math.round(avg / scale * 10000.0) / 100.0;
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                UPDATE ops.survey_answer
                SET scores = ?::jsonb, total_score = ?, suggestion = ?, status = 'SUBMITTED',
                    submitted_at = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE answer_id = ? AND status = 'PENDING'
                """,
                json.write(scores),
                score100,
                suggestion,
                now,
                now,
                user.userId(),
                answer.get("answer_id"));
        if (score100 < 60) {
            Integer follow = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.survey_followup WHERE answer_id = ? AND deleted = false",
                    Integer.class,
                    answer.get("answer_id"));
            if (follow == null || follow < 1) {
                String fuId = seq.nextId("FU", "followup", 6);
                jdbc.update(
                        """
                        INSERT INTO ops.survey_followup (
                            followup_id, answer_id, status, reset_epoch, created_at, updated_at
                        ) VALUES (?, ?, 'PENDING', ?, ?, ?)
                        """,
                        fuId,
                        answer.get("answer_id"),
                        user.resetEpoch(),
                        now,
                        now);
            }
        }
        audits.success(
                user,
                "SURVEY_ANSWER",
                String.valueOf(answer.get("answer_id")),
                "SUBMIT",
                Map.of("score100", score100),
                request);
        Map<String, Object> updated = jdbc.queryForMap(
                "SELECT * FROM ops.survey_answer WHERE answer_id = ?", answer.get("answer_id"));
        Map<String, Object> view = new LinkedHashMap<>(updated);
        view.put("survey_name", answer.get("survey_name"));
        view.put("scale", answer.get("scale"));
        view.put("dimensions", answer.get("dimensions"));
        view.put("suggest_show", answer.get("suggest_show"));
        view.put("suggest_required_low", answer.get("suggest_required_low"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("answer", pendingOut(view));
        out.put("score100", score100);
        out.put("satisfaction", stats("2020-01-01", "2099-12-31"));
        return out;
    }

    private Map<String, Object> pendingOut(Map<String, Object> a) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("answer_id", a.get("answer_id"));
        m.put("survey_id", a.get("survey_id"));
        m.put("survey_name", a.get("survey_name"));
        m.put("ticket_no", a.get("ticket_no"));
        m.put("respondent_id", a.get("respondent_id"));
        m.put("scores", a.get("scores") == null ? Map.of() : json.map(a.get("scores")));
        m.put("total_score", a.get("total_score"));
        m.put("score100", a.get("total_score"));
        m.put("suggestion", a.get("suggestion"));
        m.put("status", a.get("status"));
        m.put("submitted_at", DateTimes.formatApi(a.get("submitted_at")));
        m.put("scale", a.get("scale"));
        m.put("dimensions", a.get("dimensions") == null ? List.of() : json.mapList(a.get("dimensions")));
        m.put("suggest_show", a.get("suggest_show"));
        m.put("suggest_required_low", a.get("suggest_required_low"));
        m.put("row_version", a.get("row_version"));
        return m;
    }

    public Map<String, Object> stats(String from, String to) {
        if (from == null || from.isBlank() || to == null || to.isBlank()) {
            P3Values.invalid("from", "须提供统计起止时间");
        }
        List<Map<String, Object>> submitted = jdbc.queryForList(
                "SELECT * FROM ops.survey_answer WHERE deleted = false AND status = 'SUBMITTED'");
        List<Map<String, Object>> sat = submitted.stream()
                .filter(a -> a.get("total_score") != null && ((Number) a.get("total_score")).doubleValue() >= 80)
                .toList();
        List<String> tickets = submitted.stream().map(a -> (String) a.get("ticket_no")).distinct().toList();
        List<String> satTickets = tickets.stream().filter(no -> {
            List<Map<String, Object>> xs = submitted.stream().filter(a -> no.equals(a.get("ticket_no"))).toList();
            double avg = xs.stream().mapToDouble(a -> ((Number) a.get("total_score")).doubleValue()).average().orElse(0);
            return avg >= 80;
        }).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("by_answer", Map.of("total", submitted.size(), "satisfied", sat.size(), "rate", pct(sat.size(), submitted.size())));
        out.put("by_ticket", Map.of("total", tickets.size(), "satisfied", satTickets.size(), "rate", pct(satTickets.size(), tickets.size())));
        out.put("groups", List.of());
        out.put("stat_cutoff", DateTimes.formatApi(DateTimes.now()));
        return out;
    }

    public Map<String, Object> listSurveys(Integer page, Integer pageSize, String keyword, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, SURVEY_SORT, "survey_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.survey" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey" + where + " ORDER BY " + ss.field() + " " + ss.dir() + ", survey_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::surveyOut).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> getSurvey(String id) {
        return surveyOut(requireSurvey(id));
    }

    @Transactional
    public Map<String, Object> createSurvey(Map<String, Object> body, UserPrincipal user) {
        String name = P3Values.text(body.get("name"));
        if (name == null || name.isBlank() || name.length() > 50) {
            P3Values.invalid("name", "请填写问卷名称（不超过 50 字）");
        }
        if (!P3Values.isInt(body.get("priority")) || P3Values.asInt(body.get("priority")) < 1 || P3Values.asInt(body.get("priority")) > 99) {
            P3Values.invalid("priority", "优先级须为 1–99 的整数");
        }
        if (!(body.get("dimensions") instanceof List<?> dims) || dims.isEmpty() || dims.size() > 8) {
            P3Values.invalid("dimensions", "评价维度须为 1–8 项");
        }
        if (!P3Values.isInt(body.get("scale")) || !Set.of(5, 10).contains(P3Values.asInt(body.get("scale")))) {
            P3Values.invalid("scale", "评分制度须为 5 分制或 10 分制");
        }
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM ops.survey WHERE name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        String status = "ENABLED".equals(body.get("status")) ? "ENABLED" : "DISABLED";
        List<Map<String, Object>> dimensions = new ArrayList<>();
        int i = 0;
        for (Object d : (List<?>) body.get("dimensions")) {
            i++;
            Map<?, ?> raw = d instanceof Map<?, ?> m ? m : Map.of("dim_name", d);
            Map<String, Object> dim = new LinkedHashMap<>();
            dim.put("dim_id", raw.get("dim_id") == null ? "D" + i : String.valueOf(raw.get("dim_id")));
            dim.put("dim_name", String.valueOf(raw.get("dim_name") == null ? d : raw.get("dim_name")).trim());
            dim.put("sort_no", i);
            dim.put("required", raw.get("required") == null || Boolean.TRUE.equals(raw.get("required")));
            dimensions.add(dim);
        }
        String id = seq.nextId("SV", "survey", 6);
        OffsetDateTime now = DateTimes.now();
        int validDays = body.get("valid_days") == null ? 7 : P3Values.asInt(body.get("valid_days"));
        boolean suggestShow = body.get("suggest_show") == null || Boolean.TRUE.equals(body.get("suggest_show"));
        boolean suggestLow = body.get("suggest_required_low") == null || Boolean.TRUE.equals(body.get("suggest_required_low"));
        jdbc.update(
                """
                INSERT INTO ops.survey (
                    survey_id, name, priority, description, status, current_survey_version, scale, valid_days,
                    suggest_show, suggest_required_low, dimensions, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?,1,?,?,?,?,?::jsonb,?,?,?,?,?)
                """,
                id, name, body.get("priority"), body.get("description"), status, body.get("scale"), validDays,
                suggestShow, suggestLow, json.write(dimensions), user.resetEpoch(), user.userId(), user.userId(), now, now);
        return getSurvey(id);
    }

    @Transactional
    public Map<String, Object> updateSurvey(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> s = requireSurvey(id);
        requireVersion(body, s);
        String name = (String) s.get("name");
        if (body.containsKey("name")) {
            name = P3Values.text(body.get("name"));
            if (name == null || name.isBlank() || name.length() > 50) {
                P3Values.invalid("name", "请填写问卷名称（不超过 50 字）");
            }
            Integer dup = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.survey WHERE name = ? AND survey_id <> ? AND deleted = false", Integer.class, name, id);
            if (dup != null && dup > 0) {
                throw new ApiException(ErrorCode.DUPLICATE_NAME);
            }
        }
        if (body.containsKey("priority")
                && (!P3Values.isInt(body.get("priority"))
                        || P3Values.asInt(body.get("priority")) < 1
                        || P3Values.asInt(body.get("priority")) > 99)) {
            P3Values.invalid("priority", "优先级须为 1–99 的整数");
        }
        List<Map<String, Object>> dimensions = json.mapList(s.get("dimensions"));
        boolean dimsChanged = false;
        if (body.get("dimensions") instanceof List<?> dims) {
            if (dims.isEmpty() || dims.size() > 8) {
                P3Values.invalid("dimensions", "评价维度须为 1–8 项");
            }
            List<String> oldNames = dimensions.stream().map(d -> String.valueOf(d.get("dim_name"))).toList();
            dimensions = new ArrayList<>();
            int i = 0;
            for (Object d : dims) {
                i++;
                Map<?, ?> raw = d instanceof Map<?, ?> m ? m : Map.of("dim_name", d);
                Map<String, Object> dim = new LinkedHashMap<>();
                dim.put("dim_id", raw.get("dim_id") == null ? "D" + i : String.valueOf(raw.get("dim_id")));
                dim.put("dim_name", String.valueOf(raw.get("dim_name") == null ? d : raw.get("dim_name")).trim());
                dim.put("sort_no", i);
                dim.put("required", raw.get("required") == null || Boolean.TRUE.equals(raw.get("required")));
                dimensions.add(dim);
            }
            List<String> newNames = dimensions.stream().map(x -> String.valueOf(x.get("dim_name"))).toList();
            dimsChanged = !oldNames.equals(newNames);
        }
        int version = ((Number) s.get("current_survey_version")).intValue();
        if (dimsChanged || body.containsKey("valid_days")) {
            version++;
        }
        int rv = ((Number) s.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.survey SET
                    name = ?, priority = COALESCE(?, priority), description = COALESCE(?, description),
                    scale = COALESCE(?, scale), valid_days = COALESCE(?, valid_days),
                    suggest_show = COALESCE(?, suggest_show), suggest_required_low = COALESCE(?, suggest_required_low),
                    dimensions = ?::jsonb, current_survey_version = ?,
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE survey_id = ? AND row_version = ? AND deleted = false
                """,
                name,
                body.containsKey("priority") ? body.get("priority") : null,
                body.containsKey("description") ? body.get("description") : null,
                body.containsKey("scale") ? body.get("scale") : null,
                body.containsKey("valid_days") ? body.get("valid_days") : null,
                body.containsKey("suggest_show") ? body.get("suggest_show") : null,
                body.containsKey("suggest_required_low") ? body.get("suggest_required_low") : null,
                json.write(dimensions),
                version,
                user.userId(),
                DateTimes.now(),
                id,
                rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return getSurvey(id);
    }

    @Transactional
    public Map<String, Object> deleteSurvey(String id, UserPrincipal user) {
        requireSurvey(id);
        Integer used = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.survey_trigger WHERE survey_id = ? AND deleted = false", Integer.class, id);
        if (used != null && used > 0) {
            throw new ApiException(ErrorCode.IN_USE);
        }
        jdbc.update(
                "UPDATE ops.survey SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE survey_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> enableSurvey(String id, Map<String, Object> body, UserPrincipal user) {
        return toggleSurvey(id, body, user, true);
    }

    @Transactional
    public Map<String, Object> disableSurvey(String id, Map<String, Object> body, UserPrincipal user) {
        return toggleSurvey(id, body, user, false);
    }

    public Map<String, Object> results(String id) {
        Map<String, Object> s = requireSurvey(id);
        List<Map<String, Object>> dims = json.mapList(s.get("dimensions"));
        List<Map<String, Object>> ans = jdbc.queryForList(
                "SELECT * FROM ops.survey_answer WHERE survey_id = ? AND deleted = false", id);
        List<Map<String, Object>> sub = ans.stream().filter(a -> "SUBMITTED".equals(a.get("status"))).toList();
        int scale = ((Number) s.get("scale")).intValue();
        List<Map<String, Object>> dimOut = dims.stream().map(d -> {
            String dimId = String.valueOf(d.get("dim_id"));
            List<Double> vs = new ArrayList<>();
            for (Map<String, Object> a : sub) {
                Object v = json.map(a.get("scores")).get(dimId);
                if (v instanceof Number n) {
                    vs.add(n.doubleValue());
                }
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("dim_id", dimId);
            m.put("dim_name", d.get("dim_name"));
            m.put("avg", vs.isEmpty() ? null : Math.round(vs.stream().mapToDouble(x -> x).average().orElse(0) * 100.0) / 100.0);
            return m;
        }).toList();
        List<Map<String, Object>> distribution = new ArrayList<>();
        for (int n = 1; n <= 5; n++) {
            int finalN = n;
            long count = sub.stream()
                    .filter(a -> a.get("total_score") != null)
                    .filter(a -> Math.round((((Number) a.get("total_score")).doubleValue() / 100.0) * scale) == finalN)
                    .count();
            distribution.add(Map.of("score", n, "count", count));
        }
        List<Map<String, Object>> suggestions = sub.stream()
                .filter(a -> a.get("suggestion") != null && !String.valueOf(a.get("suggestion")).isBlank())
                .map(a -> Map.<String, Object>of("answer_id", a.get("answer_id"), "suggestion", a.get("suggestion")))
                .toList();
        List<Map<String, Object>> answers = ans.stream().map(a -> {
            Map<String, Object> m = new LinkedHashMap<>(a);
            m.put("scores", json.map(a.get("scores")));
            m.put("respondent_name", nameOf((String) a.get("respondent_id")));
            m.put("ticket_title", ticketTitle((String) a.get("ticket_no")));
            m.put("submitted_at", DateTimes.formatApi(a.get("submitted_at")));
            m.remove("scores");
            m.put("scores", json.map(a.get("scores")));
            return m;
        }).toList();
        // rebuild answers cleanly
        answers = new ArrayList<>();
        for (Map<String, Object> a : ans) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("answer_id", a.get("answer_id"));
            m.put("survey_id", a.get("survey_id"));
            m.put("ticket_no", a.get("ticket_no"));
            m.put("respondent_id", a.get("respondent_id"));
            m.put("scores", json.map(a.get("scores")));
            m.put("total_score", a.get("total_score"));
            m.put("suggestion", a.get("suggestion"));
            m.put("status", a.get("status"));
            m.put("submitted_at", DateTimes.formatApi(a.get("submitted_at")));
            m.put("respondent_name", nameOf((String) a.get("respondent_id")));
            m.put("ticket_title", ticketTitle((String) a.get("ticket_no")));
            answers.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("dims", dimOut);
        out.put("distribution", distribution);
        out.put("suggestions", suggestions);
        out.put("answers", answers);
        return out;
    }

    public Map<String, Object> listTriggers(Integer page, Integer pageSize, String keyword, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, TRIGGER_SORT, "trigger_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.survey_trigger" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey_trigger" + where + " ORDER BY " + ss.field() + " " + ss.dir() + ", trigger_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::triggerOut).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> getTrigger(String id) {
        return triggerOut(requireTrigger(id));
    }

    @Transactional
    public Map<String, Object> createTrigger(Map<String, Object> body, UserPrincipal user) {
        validateTrigger(body, false);
        String name = P3Values.text(body.get("name"));
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.survey_trigger WHERE name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        String id = seq.nextId("TRG", "trigger", 6);
        OffsetDateTime now = DateTimes.now();
        String status = "DISABLED".equals(body.get("status")) ? "DISABLED" : "ENABLED";
        jdbc.update(
                """
                INSERT INTO ops.survey_trigger (
                    trigger_id, name, survey_id, respondent_id, events, scope_mode, flow_ids,
                    delay_min, sample_pct, cooldown, status, reset_epoch, created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,?,?,?::jsonb,?,?::jsonb,?,?,?,?,?,?,?,?,?)
                """,
                id, name, body.get("survey_id"), body.get("respondent_id"), json.write(body.get("events")),
                body.get("scope_mode"), json.write(body.get("flow_ids") == null ? List.of() : body.get("flow_ids")),
                body.get("delay_min") == null ? 0 : body.get("delay_min"),
                body.get("sample_pct") == null ? 100 : body.get("sample_pct"),
                body.get("cooldown") == null ? 3 : body.get("cooldown"),
                status, user.resetEpoch(), user.userId(), user.userId(), now, now);
        return getTrigger(id);
    }

    @Transactional
    public Map<String, Object> updateTrigger(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> t = requireTrigger(id);
        requireVersion(body, t);
        validateTrigger(body, true);
        int rv = ((Number) t.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.survey_trigger SET
                    name = COALESCE(?, name),
                    survey_id = COALESCE(?, survey_id),
                    respondent_id = COALESCE(?, respondent_id),
                    events = COALESCE(?::jsonb, events),
                    scope_mode = COALESCE(?, scope_mode),
                    flow_ids = COALESCE(?::jsonb, flow_ids),
                    delay_min = COALESCE(?, delay_min),
                    sample_pct = COALESCE(?, sample_pct),
                    cooldown = COALESCE(?, cooldown),
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE trigger_id = ? AND row_version = ? AND deleted = false
                """,
                body.containsKey("name") ? P3Values.text(body.get("name")) : null,
                body.containsKey("survey_id") ? body.get("survey_id") : null,
                body.containsKey("respondent_id") ? body.get("respondent_id") : null,
                body.containsKey("events") ? json.write(body.get("events")) : null,
                body.containsKey("scope_mode") ? body.get("scope_mode") : null,
                body.containsKey("flow_ids") ? json.write(body.get("flow_ids")) : null,
                body.containsKey("delay_min") ? body.get("delay_min") : null,
                body.containsKey("sample_pct") ? body.get("sample_pct") : null,
                body.containsKey("cooldown") ? body.get("cooldown") : null,
                user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return getTrigger(id);
    }

    @Transactional
    public Map<String, Object> deleteTrigger(String id, UserPrincipal user) {
        requireTrigger(id);
        jdbc.update(
                "UPDATE ops.survey_trigger SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE trigger_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    @Transactional
    public Map<String, Object> enableTrigger(String id, Map<String, Object> body, UserPrincipal user) {
        return toggleTrigger(id, body, user, "ENABLED");
    }

    @Transactional
    public Map<String, Object> disableTrigger(String id, Map<String, Object> body, UserPrincipal user) {
        return toggleTrigger(id, body, user, "DISABLED");
    }

    public Map<String, Object> listRespondents(Integer page, Integer pageSize, String keyword, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, RESP_SORT, "respondent_id", "asc");
        StringBuilder where = new StringBuilder(" WHERE deleted = false ");
        List<Object> args = new ArrayList<>();
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND lower(name) LIKE ? ");
            args.add("%" + keyword.trim().toLowerCase() + "%");
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM ops.survey_respondent" + where, Integer.class, args.toArray());
        args.add(size);
        args.add((p - 1) * size);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey_respondent" + where + " ORDER BY " + ss.field() + " " + ss.dir()
                        + ", respondent_id LIMIT ? OFFSET ?",
                args.toArray());
        return PageSupport.pageData(rows.stream().map(this::respondentOut).toList(), total == null ? 0 : total, p, size);
    }

    public Map<String, Object> getRespondent(String id) {
        return respondentOut(requireRespondent(id));
    }

    @Transactional
    public Map<String, Object> createRespondent(Map<String, Object> body, UserPrincipal user) {
        validateRespondent(body, false);
        String name = P3Values.text(body.get("name"));
        Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.survey_respondent WHERE name = ? AND deleted = false", Integer.class, name);
        if (dup != null && dup > 0) {
            throw new ApiException(ErrorCode.DUPLICATE_NAME);
        }
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("type", body.get("type"));
        config.put("user_ids", body.get("user_ids") == null ? List.of() : body.get("user_ids"));
        config.put("group_ids", body.get("group_ids") == null ? List.of() : body.get("group_ids"));
        config.put("ticket_roles", body.get("ticket_roles") == null ? List.of() : body.get("ticket_roles"));
        config.put("group_mode", body.get("group_mode"));
        config.put("exclude_handlers", body.get("exclude_handlers") == null || Boolean.TRUE.equals(body.get("exclude_handlers")));
        String id = seq.nextId("RSP", "respondent", 6);
        OffsetDateTime now = DateTimes.now();
        jdbc.update(
                """
                INSERT INTO ops.survey_respondent (
                    respondent_id, name, current_respondent_version, config_json, reset_epoch,
                    created_by, updated_by, created_at, updated_at
                ) VALUES (?,?,1,?::jsonb,?,?,?,?,?)
                """,
                id, name, json.write(config), user.resetEpoch(), user.userId(), user.userId(), now, now);
        return getRespondent(id);
    }

    @Transactional
    public Map<String, Object> updateRespondent(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> r = requireRespondent(id);
        requireVersion(body, r);
        Map<String, Object> config = new LinkedHashMap<>(json.map(r.get("config_json")));
        Map<String, Object> merged = new LinkedHashMap<>(config);
        merged.putAll(body);
        validateRespondent(merged, true);
        if (body.containsKey("name")) {
            r.put("name", P3Values.text(body.get("name")));
        }
        for (String f : List.of("type", "user_ids", "group_ids", "ticket_roles", "group_mode", "exclude_handlers")) {
            if (body.containsKey(f)) {
                config.put(f, body.get(f));
            }
        }
        int rv = ((Number) r.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.survey_respondent
                SET name = ?, config_json = ?::jsonb, current_respondent_version = current_respondent_version + 1,
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE respondent_id = ? AND row_version = ? AND deleted = false
                """,
                body.containsKey("name") ? P3Values.text(body.get("name")) : r.get("name"),
                json.write(config), user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return getRespondent(id);
    }

    @Transactional
    public Map<String, Object> deleteRespondent(String id, UserPrincipal user) {
        requireRespondent(id);
        Integer used = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.survey_trigger WHERE respondent_id = ? AND deleted = false", Integer.class, id);
        if (used != null && used > 0) {
            throw new ApiException(ErrorCode.IN_USE);
        }
        jdbc.update(
                "UPDATE ops.survey_respondent SET deleted = true, updated_by = ?, updated_at = ?, row_version = row_version + 1 WHERE respondent_id = ?",
                user.userId(), DateTimes.now(), id);
        return Map.of("deleted", true);
    }

    public Map<String, Object> listFollowups(Integer page, Integer pageSize, String keyword, String status, String sort) {
        int p = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec ss = PageSupport.parseSort(sort, FOLLOW_SORT, "followup_id", "asc");
        List<Map<String, Object>> all = jdbc.queryForList(
                "SELECT * FROM ops.survey_followup WHERE deleted = false").stream().map(this::followupOut).toList();
        if (keyword != null && !keyword.isBlank()) {
            String k = keyword.trim().toLowerCase();
            all = all.stream()
                    .filter(f -> List.of(f.get("ticket_no"), f.get("ticket_title"), f.get("respondent_name")).stream()
                            .anyMatch(s -> s != null && String.valueOf(s).toLowerCase().contains(k)))
                    .toList();
        }
        if (status != null && !status.isBlank()) {
            all = all.stream().filter(f -> status.equals(f.get("status"))).toList();
        }
        all = new ArrayList<>(all);
        all.sort((a, b) -> {
            Object av = a.get(ss.field());
            Object bv = b.get(ss.field());
            String as = av == null ? "" : String.valueOf(av);
            String bs = bv == null ? "" : String.valueOf(bv);
            int cmp = as.compareTo(bs);
            return "desc".equals(ss.dir()) ? -cmp : cmp;
        });
        int from = Math.min((p - 1) * size, all.size());
        int to = Math.min(from + size, all.size());
        return PageSupport.pageData(all.subList(from, to), all.size(), p, size);
    }

    @Transactional
    public Map<String, Object> finishFollowup(String id, Map<String, Object> body, UserPrincipal user) {
        Map<String, Object> f = requireFollowup(id);
        requireVersion(body, f);
        if ("DONE".equals(f.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT, "该回访已登记，不能重复登记");
        }
        String result = P3Values.text(body.get("result"));
        if (result == null || result.isBlank()) {
            P3Values.invalid("result", "请填写回访结果");
        }
        int rv = ((Number) f.get("row_version")).intValue();
        OffsetDateTime now = DateTimes.now();
        int updated = jdbc.update(
                """
                UPDATE ops.survey_followup
                SET status = 'DONE', result = ?, operator_id = ?, finished_at = ?,
                    updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE followup_id = ? AND row_version = ? AND deleted = false
                """,
                result, user.userId(), now, user.userId(), now, id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", "DONE", "row_version", rv + 1);
    }

    private Map<String, Object> toggleSurvey(String id, Map<String, Object> body, UserPrincipal user, boolean enable) {
        Map<String, Object> s = requireSurvey(id);
        requireVersion(body, s);
        if (enable && json.mapList(s.get("dimensions")).isEmpty()) {
            P3Values.invalid("dimensions", "至少有一个评价维度才能启用");
        }
        String status = enable ? "ENABLED" : "DISABLED";
        int rv = ((Number) s.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.survey SET status = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE survey_id = ? AND row_version = ? AND deleted = false
                """,
                status, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    private Map<String, Object> toggleTrigger(String id, Map<String, Object> body, UserPrincipal user, String status) {
        Map<String, Object> t = requireTrigger(id);
        requireVersion(body, t);
        int rv = ((Number) t.get("row_version")).intValue();
        int updated = jdbc.update(
                """
                UPDATE ops.survey_trigger SET status = ?, updated_by = ?, updated_at = ?, row_version = row_version + 1
                WHERE trigger_id = ? AND row_version = ? AND deleted = false
                """,
                status, user.userId(), DateTimes.now(), id, rv);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        return Map.of("id", id, "status", status, "row_version", rv + 1);
    }

    private void validateTrigger(Map<String, Object> body, boolean partial) {
        if (!partial || body.containsKey("name")) {
            if (P3Values.text(body.get("name")) == null || P3Values.text(body.get("name")).isBlank()) {
                P3Values.invalid("name", "请填写规则名称");
            }
        }
        if (!partial || body.containsKey("survey_id")) {
            Integer ok = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.survey WHERE survey_id = ? AND status = 'ENABLED' AND deleted = false",
                    Integer.class, body.get("survey_id"));
            if (ok == null || ok == 0) {
                P3Values.invalid("survey_id", "关联问卷须为已启用问卷");
            }
        }
        if (!partial || body.containsKey("events")) {
            if (!(body.get("events") instanceof List<?> events)
                    || events.isEmpty()
                    || events.stream().anyMatch(e -> !Set.of("FINISHED", "CLOSED", "TERMINATED").contains(String.valueOf(e)))) {
                P3Values.invalid("events", "触发事件须选择工单结束、关闭或终止");
            }
        }
        if (!partial || body.containsKey("scope_mode")) {
            if (!Set.of("ALL", "INCLUDE", "EXCLUDE").contains(String.valueOf(body.get("scope_mode")))) {
                P3Values.invalid("scope_mode", "生效流程方式不正确");
            }
        }
        String scope = body.containsKey("scope_mode") ? String.valueOf(body.get("scope_mode")) : null;
        if (scope != null && Set.of("INCLUDE", "EXCLUDE").contains(scope)
                && (!(body.get("flow_ids") instanceof List<?> flows) || flows.isEmpty())) {
            P3Values.invalid("flow_ids", "请选择流程范围");
        }
        if (!partial || body.containsKey("respondent_id")) {
            Integer ok = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM ops.survey_respondent WHERE respondent_id = ? AND deleted = false",
                    Integer.class, body.get("respondent_id"));
            if (ok == null || ok == 0) {
                P3Values.invalid("respondent_id", "填写人方案不存在");
            }
        }
        if (body.containsKey("delay_min")
                && (!P3Values.isInt(body.get("delay_min"))
                        || P3Values.asInt(body.get("delay_min")) < 0
                        || P3Values.asInt(body.get("delay_min")) > 10080)) {
            P3Values.invalid("delay_min", "发送延迟须为 0–10080 分钟");
        }
        if (body.containsKey("sample_pct")
                && (!P3Values.isInt(body.get("sample_pct"))
                        || P3Values.asInt(body.get("sample_pct")) < 1
                        || P3Values.asInt(body.get("sample_pct")) > 100)) {
            P3Values.invalid("sample_pct", "抽样比例须为 1–100");
        }
        if (body.containsKey("cooldown")
                && (!P3Values.isInt(body.get("cooldown"))
                        || P3Values.asInt(body.get("cooldown")) < 1
                        || P3Values.asInt(body.get("cooldown")) > 20)) {
            P3Values.invalid("cooldown", "同日任务上限须为 1–20");
        }
    }

    private void validateRespondent(Map<String, Object> body, boolean partial) {
        if (!partial || body.containsKey("name")) {
            if (P3Values.text(body.get("name")) == null || P3Values.text(body.get("name")).isBlank()) {
                P3Values.invalid("name", "请填写方案名称");
            }
        }
        if (!partial || body.containsKey("type")) {
            if (!(body.get("type") instanceof List<?> types)
                    || types.isEmpty()
                    || types.stream().anyMatch(x -> !Set.of("USER", "GROUP", "TICKET_ROLE").contains(String.valueOf(x)))) {
                P3Values.invalid("type", "填写人类型须选择个人、用户组或工单相关人");
            }
            List<?> types = (List<?>) body.get("type");
            if (types.contains("USER") && (!(body.get("user_ids") instanceof List<?> u) || u.isEmpty())) {
                P3Values.invalid("user_ids", "选择个人时至少一人");
            }
            if (types.contains("GROUP") && (!(body.get("group_ids") instanceof List<?> g) || g.isEmpty())) {
                P3Values.invalid("group_ids", "选择用户组时至少一组");
            }
            if (types.contains("GROUP") && !Set.of("ALL", "ANY").contains(String.valueOf(body.get("group_mode")))) {
                P3Values.invalid("group_mode", "请选择组内填写方式");
            }
            if (types.contains("TICKET_ROLE") && (!(body.get("ticket_roles") instanceof List<?> r) || r.isEmpty())) {
                P3Values.invalid("ticket_roles", "请选择工单相关人");
            }
        }
    }

    private void requireVersion(Map<String, Object> body, Map<String, Object> row) {
        if (!P3Values.isInt(body.get("row_version"))) {
            P3Values.invalid("row_version", "须携带并发版本");
        }
        if (P3Values.asInt(body.get("row_version")) != ((Number) row.get("row_version")).intValue()) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
    }

    private Map<String, Object> requireSurvey(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey WHERE survey_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> requireTrigger(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey_trigger WHERE trigger_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> requireRespondent(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey_respondent WHERE respondent_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> requireFollowup(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT * FROM ops.survey_followup WHERE followup_id = ? AND deleted = false", id);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private Map<String, Object> surveyOut(Map<String, Object> s) {
        List<Map<String, Object>> ans = jdbc.queryForList(
                "SELECT * FROM ops.survey_answer WHERE survey_id = ? AND status = 'SUBMITTED' AND deleted = false",
                s.get("survey_id"));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("survey_id", s.get("survey_id"));
        m.put("name", s.get("name"));
        m.put("priority", s.get("priority"));
        m.put("description", s.get("description"));
        m.put("status", s.get("status"));
        m.put("current_survey_version", s.get("current_survey_version"));
        m.put("scale", s.get("scale"));
        m.put("valid_days", s.get("valid_days"));
        m.put("suggest_show", s.get("suggest_show"));
        m.put("suggest_required_low", s.get("suggest_required_low"));
        m.put("dimensions", json.mapList(s.get("dimensions")));
        m.put("row_version", s.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(s.get("updated_at")));
        m.put("release", Map.of(
                "survey_version", s.get("current_survey_version"),
                "scale", s.get("scale"),
                "valid_days", s.get("valid_days")));
        m.put("answer_count", ans.size());
        m.put("avg_score", ans.isEmpty()
                ? null
                : Math.round(ans.stream().mapToDouble(a -> ((Number) a.get("total_score")).doubleValue()).average().orElse(0) * 100.0)
                        / 100.0);
        return m;
    }

    private Map<String, Object> triggerOut(Map<String, Object> t) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("trigger_id", t.get("trigger_id"));
        m.put("name", t.get("name"));
        m.put("survey_id", t.get("survey_id"));
        m.put("respondent_id", t.get("respondent_id"));
        m.put("events", json.stringList(t.get("events")));
        m.put("scope_mode", t.get("scope_mode"));
        m.put("flow_ids", json.stringList(t.get("flow_ids")));
        m.put("delay_min", t.get("delay_min"));
        m.put("sample_pct", t.get("sample_pct"));
        m.put("cooldown", t.get("cooldown"));
        m.put("status", t.get("status"));
        m.put("row_version", t.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(t.get("updated_at")));
        String surveyName = jdbc.query(
                "SELECT name FROM ops.survey WHERE survey_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null,
                t.get("survey_id"));
        String respondentName = jdbc.query(
                "SELECT name FROM ops.survey_respondent WHERE respondent_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null,
                t.get("respondent_id"));
        m.put("survey_name", surveyName);
        m.put("respondent_name", respondentName);
        return m;
    }

    private Map<String, Object> respondentOut(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("respondent_id", r.get("respondent_id"));
        m.put("name", r.get("name"));
        m.put("current_respondent_version", r.get("current_respondent_version"));
        m.put("row_version", r.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(r.get("updated_at")));
        m.put("config", json.map(r.get("config_json")));
        return m;
    }

    private Map<String, Object> followupOut(Map<String, Object> f) {
        Map<String, Object> a = jdbc.query(
                "SELECT * FROM ops.survey_answer WHERE answer_id = ? AND deleted = false",
                rs -> {
                    if (!rs.next()) {
                        return Map.<String, Object>of();
                    }
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("ticket_no", rs.getString("ticket_no"));
                    row.put("survey_id", rs.getString("survey_id"));
                    row.put("respondent_id", rs.getString("respondent_id"));
                    row.put("total_score", rs.getObject("total_score"));
                    row.put("suggestion", rs.getString("suggestion"));
                    row.put("submitted_at", rs.getObject("submitted_at"));
                    return row;
                },
                f.get("answer_id"));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("followup_id", f.get("followup_id"));
        m.put("answer_id", f.get("answer_id"));
        m.put("status", f.get("status"));
        m.put("result", f.get("result"));
        m.put("operator_id", f.get("operator_id"));
        m.put("finished_at", DateTimes.formatApi(f.get("finished_at")));
        m.put("row_version", f.get("row_version"));
        m.put("updated_at", DateTimes.formatApi(f.get("updated_at")));
        m.put("ticket_no", a.get("ticket_no"));
        m.put("ticket_title", ticketTitle((String) a.get("ticket_no")));
        m.put("survey_id", a.get("survey_id"));
        m.put("respondent_id", a.get("respondent_id"));
        m.put("respondent_name", nameOf((String) a.get("respondent_id")));
        m.put("total_score", a.get("total_score") instanceof Number n ? n.doubleValue() : a.get("total_score"));
        m.put("suggestion", a.get("suggestion"));
        m.put("submitted_at", DateTimes.formatApi(a.get("submitted_at")));
        m.put("operator_name", nameOf((String) f.get("operator_id")));
        return m;
    }

    private String ticketTitle(String ticketNo) {
        if (ticketNo == null) {
            return null;
        }
        return jdbc.query(
                "SELECT title FROM ops.ticket WHERE ticket_no = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null,
                ticketNo);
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

    private static double pct(int a, int b) {
        return b == 0 ? 0 : Math.round((a * 10000.0) / b) / 100.0;
    }
}
