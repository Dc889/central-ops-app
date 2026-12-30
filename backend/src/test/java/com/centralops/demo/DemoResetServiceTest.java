package com.centralops.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.centralops.common.ApiException;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.password.PasswordEncoder;

class DemoResetServiceTest {
    private DemoResetService service;

    @AfterEach
    void tearDown() throws Exception {
        if (service != null) {
            service.destroy();
        }
    }

    @Test
    void triggerBumpsEpochAndReturnsCred() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        SessionService sessions = mock(SessionService.class);
        DemoResetRunner runner = mock(DemoResetRunner.class);
        service = new DemoResetService(jdbc, passwords, sessions, runner);

        when(jdbc.queryForList(contains("demo_control"))).thenReturn(List.of(controlRow(1, "SUCCESS", null, null)));
        when(jdbc.update(anyString(), any(), any(), any(), any(), any(), anyInt())).thenReturn(1);

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000099");
        request.addHeader("X-Reset-Epoch", "1");
        AuthSupport.bindConsole(request, new UserPrincipal("C1", "admin01", "P1", "陈启明", List.of("R1"), false, 0, 1));

        Map<String, Object> out = service.triggerReset(request, null);
        assertTrue(out.get("reset_job_id").toString().startsWith("RJ"));
        assertEquals(32, out.get("task_cred").toString().length());

        String job = out.get("reset_job_id").toString();
        Thread.sleep(80);
        verify(runner).run(eq(job), eq(2));
    }

    @Test
    void rejectsOldEpochOnTrigger() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        service = new DemoResetService(jdbc, mock(PasswordEncoder.class), mock(SessionService.class), mock(DemoResetRunner.class));
        when(jdbc.queryForList(contains("demo_control"))).thenReturn(List.of(controlRow(3, "SUCCESS", null, null)));

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "10000000-0000-4000-8000-000000000098");
        request.addHeader("X-Reset-Epoch", "1");
        AuthSupport.bindConsole(request, new UserPrincipal("C1", "admin01", "P1", "陈启明", List.of("R1"), false, 0, 3));

        ApiException ex = assertThrows(ApiException.class, () -> service.triggerReset(request, null));
        assertEquals(ErrorCode.STATE_CONFLICT, ex.code());
    }

    @Test
    void progressRequiresMatchingCred() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        service = new DemoResetService(jdbc, mock(PasswordEncoder.class), mock(SessionService.class), mock(DemoResetRunner.class));
        String cred = "aabbccddeeff00112233445566778899";
        String digest = DemoResetService.sha256(cred);
        when(jdbc.queryForList(contains("demo_control")))
                .thenReturn(List.of(controlRow(2, "RUNNING", "RJABC", digest, 3)));

        Map<String, Object> progress = service.getProgress("RJABC", cred);
        assertEquals(3, progress.get("step"));
        assertEquals("RUNNING", progress.get("status"));

        ApiException ex = assertThrows(ApiException.class, () -> service.getProgress("RJABC", "wrong"));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    @Test
    void consoleLoginRejectsNonAdmin() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        service = new DemoResetService(jdbc, mock(PasswordEncoder.class), mock(SessionService.class), mock(DemoResetRunner.class));
        HttpServletRequest request = new MockHttpServletRequest();
        ApiException ex = assertThrows(
                ApiException.class,
                () -> service.consoleLogin("ops01", "x", request, new org.springframework.mock.web.MockHttpServletResponse()));
        assertEquals(ErrorCode.FORBIDDEN, ex.code());
    }

    private static Map<String, Object> controlRow(int epoch, String status, String jobId, String credDigest) {
        return controlRow(epoch, status, jobId, credDigest, null);
    }

    private static Map<String, Object> controlRow(int epoch, String status, String jobId, String credDigest, Integer step) {
        Map<String, Object> row = new HashMap<>();
        row.put("reset_epoch", epoch);
        row.put("paused", "RUNNING".equals(status));
        row.put("reset_job_id", jobId);
        row.put("reset_step", step);
        row.put("reset_status", status);
        row.put("cred_digest", credDigest);
        row.put("diff_json", null);
        return row;
    }
}
