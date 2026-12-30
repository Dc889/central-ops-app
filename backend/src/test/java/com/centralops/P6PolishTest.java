package com.centralops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.centralops.ai.AgentController;
import com.centralops.ai.AgentService;
import com.centralops.ai.KbController;
import com.centralops.ai.KbService;
import com.centralops.ai.LlmController;
import com.centralops.ai.LlmService;
import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.logcenter.LogStorageController;
import com.centralops.logcenter.LogStorageService;
import com.centralops.p5.P5ProxyService;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

class P6PolishTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final JsonSupport json = new JsonSupport(new ObjectMapper());
    private final SeqSupport seq = mock(SeqSupport.class);
    private final AuditService audits = mock(AuditService.class);
    private final AccessGuard access = new AccessGuard(audits);
    private final SessionService sessions = mock(SessionService.class);
    private final OffsetDateTime now = OffsetDateTime.parse("2026-12-30T09:00:00.000+08:00");

    private final LogStorageService storageService = new LogStorageService(jdbc, seq, json);
    private final LlmService llmService = new LlmService(jdbc, json, seq);
    private final KbService kbService = new KbService(jdbc, json, seq);
    private final AgentService agentService = new AgentService(jdbc, json, seq);

    private final LogStorageController storageController = new LogStorageController(storageService, access, sessions, "demo");
    private final LlmController llmController = new LlmController(llmService, access, sessions, "demo");
    private final KbController kbController = new KbController(kbService, access, sessions, "demo");
    private final AgentController agentController = new AgentController(agentService, access, sessions, "demo");

    @BeforeEach
    void bind() {
        when(sessions.currentResetEpoch()).thenReturn(1);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest("POST", "/api/v1")));
    }

    @AfterEach
    void clear() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void createClusterAndTestAndSetDefault() {
        when(seq.nextId("LC", "log_cluster", 6)).thenReturn("LC000003");
        when(jdbc.query(contains("FROM ops.log_cluster WHERE cluster_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("LC000003")))
                .thenAnswer(inv -> List.of(clusterRow(inv.getArgument(1), "LC000003", false)));
        when(jdbc.query(contains("FROM ops.log_cluster WHERE cluster_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("LC000001")))
                .thenAnswer(inv -> List.of(clusterRow(inv.getArgument(1), "LC000001", true)));

        Map<String, Object> created = storageService.createCluster(
                Map.of("cluster_name", "验收集群", "endpoint", "http://log-store-03:9200", "scope", "PUBLIC"),
                user("sec01", "R6"));
        assertEquals("LC000003", created.get("cluster_id"));
        assertEquals(false, created.get("is_default"));
        assertTrue(created.get("updated_at").toString().endsWith("+08:00"));

        Map<String, Object> probe = storageService.testCluster(Map.of("endpoint", "http://log-store-03:9200"));
        assertEquals("NORMAL", probe.get("status"));
        assertEquals(18, probe.get("latency_ms"));

        Map<String, Object> def = storageService.setDefaultCluster("LC000001", user("sec01", "R6"));
        assertEquals(true, def.get("is_default"));

        assertEquals("OK", storageController.createCluster(
                Map.of("cluster_name", "验收集群", "endpoint", "http://log-store-03:9200", "scope", "PUBLIC"),
                writeRequest("/api/v1/log/clusters", "sec01", "R6")).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> storageController.createCluster(Map.of("cluster_name", "x", "endpoint", "http://x"), writeRequest("/api/v1/log/clusters", "ops01", "R4"))).code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/log/clusters"), eq("FORBIDDEN"), any(), any());
    }

    @Test
    void storageJobAndIgnoreFailure() {
        when(seq.nextId("SJ", "log_storage_job", 6)).thenReturn("SJ000002");
        when(jdbc.queryForObject(contains("FROM ops.log_event"), eq(Integer.class))).thenReturn(6);
        Map<String, Object> job = storageService.createStorageJob(Map.of("job_type", "ARCHIVE"), user("sec01", "R6"));
        assertEquals("SJ000002", job.get("job_id"));
        assertEquals("ARCHIVE", job.get("job_type"));
        assertEquals(6, job.get("processed"));
        assertTrue(job.get("created_at").toString().endsWith("+08:00"));

        when(jdbc.query(contains("FROM ops.log_store_failure"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("SF000001")))
                .thenReturn(List.of(Map.of("status", "PENDING")));
        assertEquals("IGNORED", storageService.ignoreStoreFailure("SF000001").get("status"));

        assertEquals("OK", storageController.createStorageJob(Map.of("job_type", "TIER"), writeRequest("/api/v1/log/storage-jobs", "sec01", "R6")).code());
        assertEquals("OK", storageController.ignore("SF000001", Map.of(), writeRequest("/api/v1/log/store-failures/SF000001/ignore", "sec01", "R6")).code());
    }

    @Test
    void llmModelEnableDisableAndCredentialRevoke() {
        when(jdbc.query(contains("FROM ops.llm_model WHERE model_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("llm-private-chat")))
                .thenAnswer(inv -> List.of(modelRow(inv.getArgument(1))));
        assertEquals("AVAILABLE", llmService.enableModel("llm-private-chat", user("sec01", "R6")).get("status"));
        assertEquals("DISABLED", llmService.disableModel("llm-private-chat", user("sec01", "R6")).get("status"));

        when(jdbc.query(contains("FROM ops.app_credential WHERE credential_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("CRED000001")))
                .thenReturn(List.of(Map.of("credential_id", "CRED000001")));
        assertEquals("REVOKED", llmService.revokeCredential("CRED000001", user("sec01", "R6")).get("status"));

        assertEquals("OK", llmController.enableModel("llm-private-chat", Map.of(), writeRequest("/api/v1/llm/models/llm-private-chat/enable", "sec01", "R6")).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> llmController.disableModel("llm-private-chat", Map.of(), writeRequest("/api/v1/llm/models/llm-private-chat/disable", "ops01", "R4"))).code());
    }

    @Test
    void ratePolicyCreateEnableDisable() {
        when(seq.nextId("QP", "llm_rate", 6)).thenReturn("QP000002");
        when(jdbc.query(contains("FROM ops.llm_rate_policy WHERE policy_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("QP000002")))
                .thenAnswer(inv -> List.of(policyRow(inv.getArgument(1), "ENABLED")));
        when(jdbc.query(contains("FROM ops.llm_rate_policy WHERE policy_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("QP000001")))
                .thenAnswer(inv -> List.of(policyRow(inv.getArgument(1), "ENABLED")));

        Map<String, Object> created = llmService.createRatePolicy(Map.of(
                "policy_name", "验收限流",
                "app_id", "APP000001",
                "dimension", "RPS",
                "limit_value", 20,
                "action", "REJECT"), user("sec01", "R6"));
        assertEquals("QP000002", created.get("policy_id"));
        assertTrue(created.get("updated_at").toString().endsWith("+08:00"));

        assertEquals("ENABLED", llmService.enableRatePolicy("QP000001", user("sec01", "R6")).get("status"));
        assertEquals("DISABLED", llmService.disableRatePolicy("QP000001", user("sec01", "R6")).get("status"));

        assertEquals(ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class,
                () -> llmService.createRatePolicy(Map.of("policy_name", "x", "dimension", "BAD", "limit_value", 1), user("sec01", "R6"))).code());
        assertEquals("OK", llmController.createRatePolicy(Map.of(
                "policy_name", "验收限流", "app_id", "APP000001", "dimension", "RPS", "limit_value", 20, "action", "REJECT"),
                writeRequest("/api/v1/llm/rate-policies", "sec01", "R6")).code());
    }

    @Test
    void deleteKbDoc() {
        when(jdbc.queryForObject(contains("FROM ops.kb_doc WHERE doc_id=?"), eq(Integer.class), eq("DOC000001"))).thenReturn(1);
        assertEquals(true, kbService.deleteDoc("DOC000001", user("sec01", "R6")).get("deleted"));
        assertEquals("OK", kbController.deleteDoc("DOC000001", writeRequest("/api/v1/kb/docs/DOC000001", "sec01", "R6")).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> kbController.deleteDoc("DOC000001", writeRequest("/api/v1/kb/docs/DOC000001", "ops01", "R4"))).code());
    }

    @Test
    void agentOfflineWithOptimisticLock() {
        when(jdbc.query(contains("FROM ops.agent_plugin_version"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("high-risk-review"), eq("1.0.0")))
                .thenAnswer(inv -> List.of(versionRow(inv.getArgument(1), 3, "PUBLISHED")))
                .thenAnswer(inv -> List.of(versionRow(inv.getArgument(1), 4, "OFFLINE")));
        Map<String, Object> out = agentService.offline("high-risk-review", "1.0.0", Map.of("row_version", 3), user("sec01", "R6"));
        assertEquals("OFFLINE", out.get("status"));
        assertEquals(4, out.get("row_version"));

        when(jdbc.query(contains("FROM ops.agent_plugin_version"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("high-risk-review"), eq("1.0.0")))
                .thenAnswer(inv -> List.of(versionRow(inv.getArgument(1), 3, "PUBLISHED")));
        assertEquals(ErrorCode.VERSION_CONFLICT, assertThrows(ApiException.class,
                () -> agentService.offline("high-risk-review", "1.0.0", Map.of("row_version", 2), user("sec01", "R6"))).code());
        assertEquals("OK", agentController.offline("high-risk-review", "1.0.0", Map.of("row_version", 3),
                writeRequest("/api/v1/agents/high-risk-review/versions/1.0.0/offline", "sec01", "R6")).code());
    }

    @Test
    void agentRunDetailOwnScopeAndNullFeedback() throws Exception {
        when(jdbc.query(contains("FROM ops.agent_run WHERE run_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("RUN000001")))
                .thenAnswer(inv -> List.of(mapAgentRun(inv.getArgument(1), "ops01", null)));
        Map<String, Object> own = agentService.getRun("RUN000001");
        assertNull(own.get("feedback"));
        assertEquals("OK", agentController.getRun("RUN000001", requestAs("GET", "/api/v1/agent-runs/RUN000001", "ops01", "R4")).code());

        when(jdbc.query(contains("FROM ops.agent_run WHERE run_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("RUN000002")))
                .thenAnswer(inv -> List.of(mapAgentRun(inv.getArgument(1), "sec01", "{}")));
        Map<String, Object> emptyFb = agentService.getRun("RUN000002");
        assertNull(emptyFb.get("feedback"));

        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> agentController.getRun("RUN000002", requestAs("GET", "/api/v1/agent-runs/RUN000002", "ops01", "R4"))).code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/agent-runs/RUN000002"), eq("FORBIDDEN"), any(), any());
    }

    @Test
    void p5ProxyDropsExpectHeader() {
        assertFalse(P5ProxyService.shouldForwardHeader("Expect"));
        assertFalse(P5ProxyService.shouldForwardHeader("expect"));
        assertFalse(P5ProxyService.shouldForwardHeader("Host"));
        assertFalse(P5ProxyService.shouldForwardHeader("Content-Length"));
        assertTrue(P5ProxyService.shouldForwardHeader("Cookie"));
        assertTrue(P5ProxyService.shouldForwardHeader("X-Reset-Epoch"));
        assertTrue(P5ProxyService.shouldForwardHeader("X-Request-Id"));
        assertFalse(P5ProxyService.shouldForwardHeader("X-P5-Internal-Token"));
    }

    private Map<String, Object> clusterRow(RowMapper<Map<String, Object>> mapper, String id, boolean isDefault) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString(1)).thenReturn(id);
        when(rs.getString(2)).thenReturn("集群-" + id);
        when(rs.getString(3)).thenReturn("http://log-store:9200");
        when(rs.getBoolean(4)).thenReturn(isDefault);
        when(rs.getString(5)).thenReturn("NORMAL");
        when(rs.getString(6)).thenReturn("PUBLIC");
        when(rs.getInt(7)).thenReturn(1);
        when(rs.getObject(8)).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private Map<String, Object> modelRow(RowMapper<Map<String, Object>> mapper) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("model_id")).thenReturn("llm-private-chat");
        when(rs.getString("model_name")).thenReturn("私有化对话模型");
        when(rs.getString("deploy_mode")).thenReturn("PRIVATE");
        when(rs.getObject("space_scope")).thenReturn("[\"SPACE-001\"]");
        when(rs.getObject("user_scope")).thenReturn("{\"mode\":\"ALL\"}");
        when(rs.getString("model_type")).thenReturn("CHAT");
        when(rs.getString("adapter")).thenReturn("OPENAI_COMPAT");
        when(rs.getObject("adapter_params")).thenReturn("{}");
        when(rs.getObject("model_params")).thenReturn("{}");
        when(rs.getString("max_data_level")).thenReturn("INTERNAL");
        when(rs.getString("meter_mode")).thenReturn("NONE");
        when(rs.getObject("meter_ref")).thenReturn(null);
        when(rs.getString("standby_model_id")).thenReturn(null);
        when(rs.getString("api_secret_masked")).thenReturn("******");
        when(rs.getString("status")).thenReturn("AVAILABLE");
        when(rs.getObject("avg_latency_ms")).thenReturn(760);
        when(rs.getInt("today_calls")).thenReturn(0);
        when(rs.getInt("row_version")).thenReturn(1);
        when(rs.getObject("updated_at")).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private Map<String, Object> policyRow(RowMapper<Map<String, Object>> mapper, String status) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString(1)).thenReturn("QP000002");
        when(rs.getString(2)).thenReturn("验收限流");
        when(rs.getString(3)).thenReturn("APP000001");
        when(rs.getString(4)).thenReturn("RPS");
        when(rs.getBigDecimal(5)).thenReturn(new BigDecimal("20.0000"));
        when(rs.getObject(6)).thenReturn(null);
        when(rs.getString(7)).thenReturn("REJECT");
        when(rs.getString(8)).thenReturn(status);
        when(rs.getInt(9)).thenReturn(1);
        when(rs.getObject(10)).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private Map<String, Object> versionRow(RowMapper<Map<String, Object>> mapper, int rowVersion, String status) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString(1)).thenReturn("1.0.0");
        when(rs.getString(2)).thenReturn(status);
        when(rs.getString(3)).thenReturn("def run(ctx): return 1");
        when(rs.getString(4)).thenReturn("TEMPLATE");
        when(rs.getString(5)).thenReturn("APP000001");
        when(rs.getString(6)).thenReturn("llm-private-chat");
        when(rs.getObject(7)).thenReturn("[\"KB000001\"]");
        when(rs.getObject(8)).thenReturn("[\"log_query\"]");
        when(rs.getBoolean(9)).thenReturn(true);
        when(rs.getInt(10)).thenReturn(rowVersion);
        when(rs.getObject(11)).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private Map<String, Object> mapAgentRun(RowMapper<Map<String, Object>> mapper, String userId, String feedback) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("run_id")).thenReturn(userId.equals("ops01") ? "RUN000001" : "RUN000002");
        when(rs.getString("plugin_key")).thenReturn("high-risk-review");
        when(rs.getString("plugin_version")).thenReturn("1.0.0");
        when(rs.getString("app_id")).thenReturn("APP000001");
        when(rs.getString("user_id")).thenReturn(userId);
        when(rs.getString("alert_id")).thenReturn("LA000001");
        when(rs.getString("model_id")).thenReturn("llm-private-chat");
        when(rs.getObject("chunk_ids")).thenReturn("[\"CK000001\"]");
        when(rs.getObject("trace")).thenReturn("[]");
        when(rs.getObject("conclusion")).thenReturn("{\"risk\":\"高\"}");
        when(rs.getObject("latency_ms")).thenReturn(1380);
        when(rs.getString("status")).thenReturn("SUCCESS");
        when(rs.getString("error_code")).thenReturn(null);
        when(rs.getString("mode")).thenReturn("RUN");
        when(rs.getObject("feedback")).thenReturn(feedback);
        when(rs.getInt("row_version")).thenReturn(1);
        when(rs.getObject("updated_at")).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private MockHttpServletRequest writeRequest(String path, String userId, String role) {
        MockHttpServletRequest request = requestAs("POST", path, userId, role);
        request.addHeader("X-Request-Id", "11111111-1111-1111-1111-111111111111");
        request.addHeader("X-Reset-Epoch", "1");
        return request;
    }

    private MockHttpServletRequest requestAs(String method, String path, String userId, String role) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        AuthSupport.bind(request, user(userId, role));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private static UserPrincipal user(String userId, String role) {
        return new UserPrincipal("s", userId, "p", userId, List.of(role), false, 0, 1);
    }
}
