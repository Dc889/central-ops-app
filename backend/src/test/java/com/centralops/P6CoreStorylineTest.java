package com.centralops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.centralops.alert.AlertPipeline;
import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.demo.DemoStoryService;
import com.centralops.logcenter.LogMonitorService;
import com.centralops.logcenter.LogSearchService;
import com.centralops.mon.PolicyJudge;
import com.centralops.sys.WriteSuccessAuditInterceptor;
import com.centralops.ticket.OffboardingService;
import com.centralops.ticket.P3Json;
import com.centralops.ticket.SurveyService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class P6CoreStorylineTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final JsonSupport json = new JsonSupport(new ObjectMapper());
    private final P3Json p3Json = new P3Json(json);
    private final SeqSupport seq = mock(SeqSupport.class);
    private final AuditService audits = mock(AuditService.class);
    private final AlertPipeline pipeline = mock(AlertPipeline.class);

    @Test
    void injectTempRejectsMissingHost() {
        when(jdbc.queryForObject(contains("cmdb_host"), eq(Integer.class), eq("HOST999999"))).thenReturn(0);
        DemoStoryService service = new DemoStoryService(jdbc, json, pipeline);
        UserPrincipal console = new UserPrincipal("C1", "admin01", "P000001", "陈启明", List.of("R1"), false, 0, 1);
        ApiException ex = assertThrows(
                ApiException.class,
                () -> service.injectTemp(Map.of("ci_id", "HOST999999", "slot_no", 2, "value", 92), console));
        assertEquals(ErrorCode.NOT_FOUND, ex.code());
    }

    @Test
    void policyJudgeFiresAfterThreeConsecutiveHighTemps() {
        PolicyJudge.Rule rule = new PolicyJudge.Rule("MAJOR", ">", 85, 3);
        PolicyJudge.State state = PolicyJudge.State.empty();
        PolicyJudge.Verdict v1 = PolicyJudge.judge(state, List.of(rule), 3, 1, 92);
        PolicyJudge.Verdict v2 = PolicyJudge.judge(v1.state(), List.of(rule), 3, 2, 92);
        PolicyJudge.Verdict v3 = PolicyJudge.judge(v2.state(), List.of(rule), 3, 3, 92);
        assertTrue(v3.fire() != null);
        PolicyJudge.Verdict cool1 = PolicyJudge.judge(v3.state(), List.of(rule), 3, 4, 60);
        PolicyJudge.Verdict cool2 = PolicyJudge.judge(cool1.state(), List.of(rule), 3, 5, 60);
        PolicyJudge.Verdict cool3 = PolicyJudge.judge(cool2.state(), List.of(rule), 3, 6, 60);
        assertTrue(cool3.recovered());
    }

    @Test
    void reconcileSnapshotCreateAndGet() {
        when(jdbc.queryForObject(contains("ONSITE"), eq(Integer.class))).thenReturn(22);
        when(jdbc.queryForObject(contains("alert_event"), eq(Integer.class))).thenReturn(10);
        when(jdbc.queryForObject(contains("cmdb_host"), eq(Integer.class))).thenReturn(12);
        when(jdbc.queryForObject(contains("cmdb_card"), eq(Integer.class))).thenReturn(48);
        when(jdbc.query(contains("AVG(total_score)"), any(ResultSetExtractor.class))).thenReturn(80.0);
        when(jdbc.queryForList(contains("survey_answer"))).thenReturn(List.of(
                Map.of("ticket_no", "T1", "total_score", 100.0),
                Map.of("ticket_no", "T1", "total_score", 40.0),
                Map.of("ticket_no", "T2", "total_score", 86.67),
                Map.of("ticket_no", "T3", "total_score", 100.0),
                Map.of("ticket_no", "T4", "total_score", 100.0)));
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
        when(jdbc.queryForObject(contains("stat_snapshot"), eq(Integer.class), any())).thenReturn(1);
        Map<String, Object> snap = new LinkedHashMap<>();
        snap.put("recon_id", "SNAP001");
        snap.put("stat_cutoff", java.time.OffsetDateTime.parse("2026-12-30T10:00:00+08:00"));
        snap.put("range_start", java.time.OffsetDateTime.parse("2026-12-29T10:00:00+08:00"));
        snap.put("onsite_count", 22);
        snap.put("active_alert_count", 10);
        snap.put("satisfaction", 0.8);
        snap.put("detail_ids", Map.of("host_count", 12, "card_count", 48));
        snap.put("created_at", java.time.OffsetDateTime.parse("2026-12-30T10:00:00+08:00"));
        when(jdbc.queryForMap(contains("stat_snapshot"), any())).thenReturn(snap);

        DemoStoryService service = new DemoStoryService(jdbc, json, pipeline);
        UserPrincipal console = new UserPrincipal("C1", "admin01", "P000001", "陈启明", List.of("R1"), false, 0, 1);
        Map<String, Object> created = service.createReconcileSnapshot(console);
        assertEquals("SNAP001", created.get("snapshot_id"));
        assertEquals(22, created.get("onsite_count"));
        Map<String, Object> got = service.getReconcileSnapshot("SNAP001");
        assertEquals("SNAP001", got.get("snapshot_id"));
    }

    @Test
    void surveyPendingAndSubmitRecalculatesSatisfaction() {
        Map<String, Object> pendingRow = new LinkedHashMap<>();
        pendingRow.put("answer_id", "ANS000004");
        pendingRow.put("survey_id", "SV000001");
        pendingRow.put("ticket_no", "TK202612290007");
        pendingRow.put("respondent_id", "apply01");
        pendingRow.put("scores", Map.of());
        pendingRow.put("total_score", null);
        pendingRow.put("suggestion", null);
        pendingRow.put("status", "PENDING");
        pendingRow.put("submitted_at", null);
        pendingRow.put("survey_name", "入场满意度");
        pendingRow.put("scale", 5);
        pendingRow.put("dimensions", List.of(
                Map.of("dim_id", "D1", "dim_name", "响应"),
                Map.of("dim_id", "D2", "dim_name", "质量"),
                Map.of("dim_id", "D3", "dim_name", "态度")));
        pendingRow.put("suggest_show", true);
        pendingRow.put("suggest_required_low", true);
        pendingRow.put("row_version", 1);
        when(jdbc.queryForList(contains("survey_answer a"), eq("apply01"))).thenReturn(List.of(pendingRow));

        Map<String, Object> submitRow = new LinkedHashMap<>(pendingRow);
        when(jdbc.queryForList(
                        contains("answer_id = ? OR"),
                        ArgumentMatchers.<Object>any(),
                        ArgumentMatchers.<Object>any(),
                        ArgumentMatchers.<Object>any(),
                        ArgumentMatchers.<Object>any()))
                .thenReturn(List.of(submitRow));
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
        when(jdbc.queryForObject(contains("survey_followup"), eq(Integer.class), any())).thenReturn(0);

        Map<String, Object> updated = new LinkedHashMap<>();
        updated.put("answer_id", "ANS000004");
        updated.put("survey_id", "SV000001");
        updated.put("ticket_no", "TK202612290007");
        updated.put("respondent_id", "apply01");
        updated.put("scores", Map.of("D1", 5, "D2", 5, "D3", 5));
        updated.put("total_score", 100.0);
        updated.put("suggestion", "很好");
        updated.put("status", "SUBMITTED");
        updated.put("submitted_at", java.time.OffsetDateTime.parse("2026-12-30T10:00:00+08:00"));
        updated.put("row_version", 2);
        when(jdbc.queryForMap(contains("survey_answer WHERE answer_id"), eq("ANS000004"))).thenReturn(updated);
        when(jdbc.queryForList(contains("status = 'SUBMITTED'"))).thenReturn(List.of(
                Map.of("ticket_no", "T1", "total_score", 100.0),
                Map.of("ticket_no", "T2", "total_score", 100.0)));

        SurveyService surveys = new SurveyService(jdbc, p3Json, seq, audits);
        UserPrincipal user = new UserPrincipal("S1", "apply01", "P000011", "刘洋", List.of("R7"), false, 0, 1);
        Map<String, Object> pending = surveys.pendingForUser(user);
        assertEquals(1, ((Number) pending.get("total")).intValue());

        MockHttpServletRequest req = new MockHttpServletRequest();
        Map<String, Object> submitted = surveys.submitAnswer(
                "ANS000004",
                Map.of("scores", Map.of("D1", 5, "D2", 5, "D3", 5), "suggestion", "很好"),
                user,
                req);
        assertEquals(100.0, ((Number) submitted.get("score100")).doubleValue());
        verify(audits).success(eq(user), eq("SURVEY_ANSWER"), eq("ANS000004"), eq("SUBMIT"), any(), eq(req));

        ApiException bad = assertThrows(
                ApiException.class,
                () -> surveys.submitAnswer(
                        "ANS000004", Map.of("scores", Map.of("D1", 9, "D2", 5, "D3", 5)), user, req));
        assertEquals(ErrorCode.VALIDATION_FAILED, bad.code());
    }

    @Test
    void offboardingTransfersAndDisablesAccount() {
        when(seq.nextId(eq("OB"), eq("offboard"), eq(6))).thenReturn("OB000001");
        when(jdbc.queryForList(contains("cmdb_person WHERE person_id"), eq("P000016")))
                .thenReturn(List.of(Map.of(
                        "person_id", "P000016",
                        "user_id", "leave01",
                        "presence_status", "ONSITE",
                        "name", "许诺")));
        when(jdbc.queryForList(contains("sys_user u"), eq("ops04")))
                .thenReturn(List.of(Map.of("user_id", "ops04", "person_id", "P000017", "status", "ACTIVE")));
        when(jdbc.queryForObject(contains("offboard_record"), eq(Integer.class), eq("P000016"))).thenReturn(0);
        when(jdbc.queryForList(contains("cmdb_maintainer"), eq("P000016")))
                .thenReturn(List.of(Map.of(
                        "maint_id", "M-HOST000009",
                        "ci_id", "HOST000009",
                        "is_primary", true,
                        "status", "ACTIVE")));
        when(jdbc.queryForList(
                        contains("person_id = ? AND ci_id = ?"),
                        eq("P000017"),
                        eq("HOST000009")))
                .thenReturn(List.of());
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
        when(jdbc.update(anyString(), any(), any())).thenReturn(1);
        when(jdbc.queryForList(contains("offboard_record r"), eq("OB000001")))
                .thenReturn(List.of(Map.of(
                        "offboard_id", "OB000001",
                        "person_id", "P000016",
                        "person_name", "许诺",
                        "reason", "演示离场回收",
                        "operator_id", "admin01",
                        "status", "DONE",
                        "started_at", java.time.OffsetDateTime.parse("2026-12-30T10:00:00+08:00"))));
        when(jdbc.queryForList(contains("offboard_item"), eq("OB000001"))).thenReturn(List.of());
        when(jdbc.queryForList(contains("offboard_handover"), eq("OB000001"))).thenReturn(List.of());

        OffboardingService service = new OffboardingService(jdbc, seq, audits);
        UserPrincipal admin = new UserPrincipal("S1", "admin01", "P000001", "陈启明", List.of("R1"), false, 0, 1);
        MockHttpServletRequest req = new MockHttpServletRequest();
        Map<String, Object> out = service.offboard(
                Map.of("person_id", "P000016", "successor_user_id", "ops04"), admin, req);
        assertEquals("OB000001", out.get("offboard_id"));
        verify(audits).success(eq(admin), eq("OFFBOARD"), eq("OB000001"), eq("OFFBOARD"), any(), eq(req));
        verify(jdbc, atLeastOnce()).update(contains("status = 'DISABLED'"), any(), any(), eq("leave01"));
        verify(jdbc, atLeastOnce()).update(contains("OFFBOARDED"), any(), any(), eq("P000016"));
    }

    @Test
    void writeSuccessAuditInterceptorRecordsWhenMissing() throws Exception {
        AuditService real = mock(AuditService.class);
        when(real.alreadyRecorded(any())).thenReturn(false);
        WriteSuccessAuditInterceptor interceptor = new WriteSuccessAuditInterceptor(real);
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/cmdb/hosts");
        MockHttpServletResponse resp = new MockHttpServletResponse();
        resp.setStatus(200);
        UserPrincipal user = new UserPrincipal("S1", "admin01", "P000001", "陈启明", List.of("R1"), false, 0, 1);
        AuthSupport.bind(req, user);
        interceptor.afterCompletion(req, resp, new Object(), null);
        verify(real).success(eq(user), eq("API"), eq("/api/v1/cmdb/hosts"), eq("POST"), any(), eq(req));
    }

    @Test
    @SuppressWarnings("unchecked")
    void createLogDashboardPersistsLayout() {
        when(jdbc.queryForObject(contains("dashboard_name"), eq(Integer.class), any(), any())).thenReturn(0);
        when(seq.nextId(eq("LD"), eq("log_dash"), eq(6))).thenReturn("LD000099");
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
        when(jdbc.query(contains("log_dashboard WHERE dashboard_id"), any(RowMapper.class), eq("LD000099")))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    java.sql.ResultSet rs = mock(java.sql.ResultSet.class);
                    when(rs.getString("dashboard_id")).thenReturn("LD000099");
                    when(rs.getString("dashboard_name")).thenReturn("演示仪表盘");
                    when(rs.getString("owner_user_id")).thenReturn("ops01");
                    when(rs.getBoolean("shared")).thenReturn(false);
                    when(rs.getString("share_scope")).thenReturn("PRIVATE");
                    when(rs.getObject("panels")).thenReturn(List.of(Map.of("panel_id", "P1")));
                    when(rs.getInt("row_version")).thenReturn(1);
                    when(rs.getObject("updated_at"))
                            .thenReturn(java.time.OffsetDateTime.parse("2026-12-30T10:00:00+08:00"));
                    return List.of(mapper.mapRow(rs, 0));
                });
        LogSearchService search = mock(LogSearchService.class);
        LogMonitorService service = new LogMonitorService(jdbc, json, seq, search, audits);
        UserPrincipal user = new UserPrincipal("S1", "ops01", "P000006", "李明", List.of("R4"), false, 0, 1);
        MockHttpServletRequest req = new MockHttpServletRequest();
        Map<String, Object> body = new HashMap<>();
        body.put("dashboard_name", "演示仪表盘");
        body.put("panels", List.of(Map.of("panel_id", "P1", "title", "级别分布")));
        Map<String, Object> created = service.createDashboard(body, user, req);
        assertEquals("LD000099", created.get("dashboard_id"));
        assertEquals("演示仪表盘", created.get("dashboard_name"));
        verify(audits).success(eq(user), eq("LOG_DASHBOARD"), eq("LD000099"), eq("CREATE"), any(), eq(req));
    }
}
