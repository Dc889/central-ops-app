package com.centralops;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import com.centralops.common.ApiResponse;
import com.centralops.common.AuditService;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.SeqSupport;
import com.centralops.common.UserPrincipal;
import com.centralops.logcenter.LogClusterController;
import com.centralops.logcenter.LogClusterService;
import com.centralops.logcenter.LogStorageController;
import com.centralops.logcenter.LogStorageService;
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

class P4GetListTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final JsonSupport json = new JsonSupport(new ObjectMapper());
    private final AuditService audits = mock(AuditService.class);
    private final AccessGuard access = new AccessGuard(audits);
    private final SessionService sessions = mock(SessionService.class);
    private final OffsetDateTime now = OffsetDateTime.parse("2026-12-29T09:00:00.000+08:00");

    private final LogClusterService clusterService = new LogClusterService(jdbc, json, mock(SeqSupport.class));
    private final LogStorageService storageService = new LogStorageService(jdbc, mock(SeqSupport.class), json);
    private final LlmService llmService = new LlmService(jdbc, json, mock(SeqSupport.class));
    private final KbService kbService = new KbService(jdbc, json, mock(SeqSupport.class));
    private final AgentService agentService = new AgentService(jdbc, json, mock(SeqSupport.class));

    private final LogClusterController clusterController = new LogClusterController(clusterService, access, sessions, "demo");
    private final LogStorageController storageController = new LogStorageController(storageService, access, sessions, "demo");
    private final LlmController llmController = new LlmController(llmService, access, sessions, "demo");
    private final KbController kbController = new KbController(kbService, access, sessions, "demo");
    private final AgentController agentController = new AgentController(agentService, access, sessions, "demo");

    @BeforeEach
    void bind() {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest("GET", "/api/v1")));
    }

    @AfterEach
    void clear() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void clusterRunsListReturnsPageWithoutGroupsAndFiltersSaved() throws Exception {
        when(jdbc.queryForObject(contains("FROM ops.log_cluster_run"), eq(Integer.class), eq(true))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.log_cluster_run"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(true), eq(20), eq(0)))
                .thenAnswer(inv -> List.of(mapClusterRun(inv.getArgument(1))));

        Map<String, Object> page = clusterService.listRuns(1, 20, true);
        assertEquals(1, page.get("total"));
        @SuppressWarnings("unchecked")
        Map<String, Object> item = ((List<Map<String, Object>>) page.get("items")).getFirst();
        assertEquals("CRUN000001", item.get("cluster_run_id"));
        assertTrue(item.get("updated_at").toString().endsWith("+08:00"));
        assertTrue(item.containsKey("summary"));
        assertTrue(!item.containsKey("groups"));

        MockHttpServletRequest request = requestAs("GET", "/api/v1/log/cluster-runs", "sec01", "R6");
        assertEquals("OK", clusterController.listRuns(1, 20, true, request).code());
    }

    @Test
    void clusterRunsForbiddenForGuest() {
        MockHttpServletRequest request = requestAs("GET", "/api/v1/log/cluster-runs", "guest01", "R8");
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class, () -> clusterController.listRuns(1, 20, null, request)).code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/log/cluster-runs"), eq("FORBIDDEN"), any(), any());
    }

    @Test
    void clustersRoutesAndStorageJobsListAlignFrontendFields() throws Exception {
        when(jdbc.queryForObject(contains("FROM ops.log_cluster "), eq(Integer.class))).thenReturn(2);
        when(jdbc.query(contains("FROM ops.log_cluster "), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(100), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("LC000001");
                    when(rs.getString(2)).thenReturn("日志检索集群");
                    when(rs.getString(3)).thenReturn("http://log-store-01:9200");
                    when(rs.getBoolean(4)).thenReturn(true);
                    when(rs.getString(5)).thenReturn("NORMAL");
                    when(rs.getString(6)).thenReturn("PUBLIC");
                    when(rs.getInt(7)).thenReturn(1);
                    when(rs.getObject(8)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        Map<String, Object> clusters = storageService.listClusters(1, 100);
        @SuppressWarnings("unchecked")
        Map<String, Object> c = ((List<Map<String, Object>>) clusters.get("items")).getFirst();
        assertEquals("LC000001", c.get("cluster_id"));
        assertEquals(true, c.get("is_default"));
        assertTrue(c.get("updated_at").toString().endsWith("+08:00"));

        when(jdbc.queryForObject(contains("FROM ops.log_route "), eq(Integer.class))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.log_route "), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(100), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("LR000001");
                    when(rs.getString(2)).thenReturn("默认存储路由");
                    when(rs.getString(3)).thenReturn("BASTION");
                    when(rs.getString(4)).thenReturn("LC000001");
                    when(rs.getString(5)).thenReturn("ENABLED");
                    when(rs.getInt(6)).thenReturn(1);
                    when(rs.getObject(7)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        assertEquals("LR000001", ((List<Map<String, Object>>) storageService.listRoutes(1, 100).get("items")).getFirst().get("route_id"));

        when(jdbc.queryForObject(contains("FROM ops.log_storage_job "), eq(Integer.class))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.log_storage_job "), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(20), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("SJ000001");
                    when(rs.getString(2)).thenReturn("TIER");
                    when(rs.getObject(3)).thenReturn(6);
                    when(rs.getObject(4)).thenReturn(120);
                    when(rs.getString(5)).thenReturn("SUCCESS");
                    when(rs.getObject(6)).thenReturn(now);
                    when(rs.getObject(7)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        Map<String, Object> job = ((List<Map<String, Object>>) storageService.listStorageJobs(1, 20).get("items")).getFirst();
        assertEquals("SJ000001", job.get("job_id"));
        assertTrue(job.get("created_at").toString().endsWith("+08:00"));

        assertEquals("OK", storageController.clusters(1, 100, requestAs("GET", "/api/v1/log/clusters", "sec01", "R6")).code());
        assertEquals("OK", storageController.routes(1, 100, requestAs("GET", "/api/v1/log/routes", "sec01", "R6")).code());
        assertEquals("OK", storageController.storageJobs(1, 20, requestAs("GET", "/api/v1/log/storage-jobs", "sec01", "R6")).code());
    }

    @Test
    void storageListsForbiddenForOps() {
        MockHttpServletRequest request = requestAs("GET", "/api/v1/log/clusters", "ops01", "R4");
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class, () -> storageController.clusters(1, 20, request)).code());
        verify(audits).denied(any(), eq("ACCESS"), eq("/api/v1/log/clusters"), eq("FORBIDDEN"), any(), any());
    }

    @Test
    void appsAndRatePoliciesList() throws Exception {
        when(jdbc.queryForObject(contains("FROM ops.gw_app a"), eq(Integer.class))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.gw_app_member"), ArgumentMatchers.<RowMapper<String>>any(), eq("APP000001")))
                .thenReturn(List.of("ops01", "sec01"));
        when(jdbc.query(contains("FROM ops.gw_app a"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(100), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("APP000001");
                    when(rs.getString(2)).thenReturn("日志分析助手");
                    when(rs.getString(3)).thenReturn("SPACE-001");
                    when(rs.getString(4)).thenReturn("sec01");
                    when(rs.getString(5)).thenReturn("BIZ-001");
                    when(rs.getString(6)).thenReturn("ACTIVE");
                    when(rs.getInt(7)).thenReturn(1);
                    when(rs.getObject(8)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        Map<String, Object> app = ((List<Map<String, Object>>) llmService.listApps(1, 100, user("sec01", "R6")).get("items")).getFirst();
        assertEquals("APP000001", app.get("app_id"));
        assertEquals("ENABLED", app.get("status"));
        assertEquals(List.of("ops01", "sec01"), app.get("member_ids"));
        assertTrue(app.get("updated_at").toString().endsWith("+08:00"));

        when(jdbc.queryForObject(contains("FROM ops.llm_rate_policy"), eq(Integer.class))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.llm_rate_policy"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq(100), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("QP000001");
                    when(rs.getString(2)).thenReturn("日志分析助手调用限额");
                    when(rs.getString(3)).thenReturn("APP000001");
                    when(rs.getString(4)).thenReturn("RPS");
                    when(rs.getBigDecimal(5)).thenReturn(new BigDecimal("10.0000"));
                    when(rs.getObject(6)).thenReturn(null);
                    when(rs.getString(7)).thenReturn("REJECT");
                    when(rs.getString(8)).thenReturn("ENABLED");
                    when(rs.getInt(9)).thenReturn(1);
                    when(rs.getObject(10)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        Map<String, Object> policy = ((List<Map<String, Object>>) llmService.listRatePolicies(1, 100).get("items")).getFirst();
        assertEquals("QP000001", policy.get("policy_id"));
        assertEquals(0, new BigDecimal("10").compareTo((BigDecimal) policy.get("limit_value")));

        assertEquals("OK", llmController.listApps(1, 100, requestAs("GET", "/api/v1/apps", "sec01", "R6")).code());
        assertEquals("OK", llmController.ratePolicies(1, 100, requestAs("GET", "/api/v1/llm/rate-policies", "sec01", "R6")).code());
    }

    @Test
    void appsForbiddenForDeskAndRatePoliciesForbiddenForOps() {
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> llmController.listApps(1, 20, requestAs("GET", "/api/v1/apps", "desk01", "R5"))).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> llmController.ratePolicies(1, 20, requestAs("GET", "/api/v1/llm/rate-policies", "ops01", "R4"))).code());
    }

    @Test
    void kbDocsListAndNotFound() throws Exception {
        when(jdbc.query(contains("FROM ops.kb_base"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("KB000001")))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString("kb_id")).thenReturn("KB000001");
                    when(rs.getString("kb_name")).thenReturn("高危操作处置知识库");
                    when(rs.getString("description")).thenReturn(null);
                    when(rs.getString("process_mode")).thenReturn("HEADING");
                    when(rs.getInt("chunk_size")).thenReturn(500);
                    when(rs.getInt("overlap")).thenReturn(50);
                    when(rs.getObject("visibility")).thenReturn("{\"mode\":\"SPECIFIED\"}");
                    when(rs.getString("embed_model")).thenReturn(null);
                    when(rs.getString("app_id")).thenReturn(null);
                    when(rs.getString("data_level")).thenReturn("INTERNAL");
                    when(rs.getInt("row_version")).thenReturn(1);
                    when(rs.getObject("updated_at")).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        when(jdbc.queryForObject(contains("FROM ops.kb_doc WHERE kb_id=? AND deleted=false"), eq(Integer.class), eq("KB000001")))
                .thenReturn(1);
        when(jdbc.query(contains("FROM ops.kb_doc WHERE kb_id=?"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("KB000001"), eq(20), eq(0)))
                .thenAnswer(inv -> {
                    RowMapper<Map<String, Object>> mapper = inv.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    when(rs.getString(1)).thenReturn("DOC000001");
                    when(rs.getString(2)).thenReturn("KB000001");
                    when(rs.getString(3)).thenReturn("高危命令处置规范");
                    when(rs.getString(4)).thenReturn("READY");
                    when(rs.getInt(5)).thenReturn(3);
                    when(rs.getString(6)).thenReturn("INTERNAL");
                    when(rs.getInt(7)).thenReturn(1);
                    when(rs.getObject(8)).thenReturn(now);
                    return List.of(mapper.mapRow(rs, 0));
                });
        Map<String, Object> doc = ((List<Map<String, Object>>) kbService.listDocs("KB000001", 1, 20).get("items")).getFirst();
        assertEquals("DOC000001", doc.get("doc_id"));
        assertEquals(3, doc.get("chunk_count"));
        assertTrue(doc.get("updated_at").toString().endsWith("+08:00"));

        when(jdbc.query(contains("FROM ops.kb_base"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("KB-MISS")))
                .thenReturn(List.of());
        assertEquals(ErrorCode.NOT_FOUND, assertThrows(ApiException.class, () -> kbService.listDocs("KB-MISS", 1, 20)).code());

        assertEquals("OK", kbController.listDocs("KB000001", 1, 20, requestAs("GET", "/api/v1/kb/KB000001/docs", "sec01", "R6")).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> kbController.listDocs("KB000001", 1, 20, requestAs("GET", "/api/v1/kb/KB000001/docs", "guest01", "R8"))).code());
    }

    @Test
    void agentRunsListFiltersByAlertAndOwnScope() throws Exception {
        when(jdbc.queryForObject(contains("FROM ops.agent_run"), eq(Integer.class), eq("ops01"), eq("LA000001"))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.agent_run"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("ops01"), eq("LA000001"), eq(50), eq(0)))
                .thenAnswer(inv -> List.of(mapAgentRun(inv.getArgument(1))));
        Map<String, Object> run = ((List<Map<String, Object>>) agentService.listRuns(1, 50, "LA000001", user("ops01", "R4")).get("items")).getFirst();
        assertEquals("RUN000001", run.get("run_id"));
        assertEquals("RUN", run.get("mode"));
        assertEquals(null, run.get("feedback"));
        assertTrue(run.get("updated_at").toString().endsWith("+08:00"));

        when(jdbc.queryForObject(contains("FROM ops.agent_run"), eq(Integer.class), eq("ops01"))).thenReturn(1);
        when(jdbc.query(contains("FROM ops.agent_run"), ArgumentMatchers.<RowMapper<Map<String, Object>>>any(), eq("ops01"), eq(50), eq(0)))
                .thenAnswer(inv -> List.of(mapAgentRun(inv.getArgument(1))));
        assertEquals("OK", agentController.listRuns(1, 50, null, requestAs("GET", "/api/v1/agent-runs", "ops01", "R4")).code());
        assertEquals(ErrorCode.FORBIDDEN, assertThrows(ApiException.class,
                () -> agentController.listRuns(1, 50, null, requestAs("GET", "/api/v1/agent-runs", "desk01", "R5"))).code());
    }

    @Test
    void invalidPageSizeRejected() {
        assertEquals(ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class, () -> storageService.listClusters(1, 10)).code());
        assertEquals(ErrorCode.VALIDATION_FAILED, assertThrows(ApiException.class, () -> clusterService.listRuns(0, 20, null)).code());
    }

    private Map<String, Object> mapClusterRun(RowMapper<Map<String, Object>> mapper) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("cluster_run_id")).thenReturn("CRUN000001");
        when(rs.getString("cluster_rule_id")).thenReturn("CL000001");
        when(rs.getString("parent_run_id")).thenReturn(null);
        when(rs.getString("user_id")).thenReturn("sec01");
        when(rs.getBoolean("saved")).thenReturn(true);
        when(rs.getString("status")).thenReturn("SUCCESS");
        when(rs.getString("error_code")).thenReturn(null);
        when(rs.getObject("summary")).thenReturn("{\"group_count\":5,\"total\":200}");
        when(rs.getInt("row_version")).thenReturn(1);
        when(rs.getObject("updated_at")).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private Map<String, Object> mapAgentRun(RowMapper<Map<String, Object>> mapper) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("run_id")).thenReturn("RUN000001");
        when(rs.getString("plugin_key")).thenReturn("high-risk-review");
        when(rs.getString("plugin_version")).thenReturn("1.0.0");
        when(rs.getString("app_id")).thenReturn("APP000001");
        when(rs.getString("user_id")).thenReturn("ops01");
        when(rs.getString("alert_id")).thenReturn("LA000001");
        when(rs.getString("model_id")).thenReturn("llm-private-chat");
        when(rs.getObject("chunk_ids")).thenReturn("[\"CK000001\"]");
        when(rs.getObject("trace")).thenReturn("[]");
        when(rs.getObject("conclusion")).thenReturn("{\"risk\":\"高\"}");
        when(rs.getObject("latency_ms")).thenReturn(1380);
        when(rs.getString("status")).thenReturn("SUCCESS");
        when(rs.getString("error_code")).thenReturn(null);
        when(rs.getString("mode")).thenReturn("RUN");
        when(rs.getObject("feedback")).thenReturn(null);
        when(rs.getInt("row_version")).thenReturn(1);
        when(rs.getObject("updated_at")).thenReturn(now);
        return mapper.mapRow(rs, 0);
    }

    private MockHttpServletRequest requestAs(String method, String path, String userId, String role) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        AuthSupport.bind(request, user(userId, role));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return request;
    }

    private static UserPrincipal user(String id, String role) {
        return new UserPrincipal("s", id, "p", id, List.of(role), false, 0, 1);
    }
}
