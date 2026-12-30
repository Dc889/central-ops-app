package com.centralops.demo;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.centralops.p5.P5Sidecar;
import com.centralops.sys.DemoDataSeeder;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;

class DemoResetRunnerTest {
    @Test
    @SuppressWarnings("unchecked")
    void runsSevenStepsAndMarksSuccess() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        List<String> sqls = new ArrayList<>();
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
            sqls.add(inv.getArgument(0));
            return 1;
        });
        when(jdbc.update(anyString())).thenAnswer(inv -> {
            sqls.add(inv.getArgument(0));
            return 1;
        });
        when(jdbc.query(anyString(), any(ResultSetExtractor.class))).thenReturn(2);
        when(jdbc.queryForObject(anyString(), eq(Integer.class))).thenReturn(12);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any())).thenReturn(1);
        when(jdbc.queryForObject(contains("admin01"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForObject(contains("OFFLINE"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForObject(contains("P000101"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForObject(contains("HOST000003"), eq(Integer.class))).thenReturn(1);
        when(jdbc.queryForObject(contains("cmdb_host WHERE deleted"), eq(Integer.class))).thenReturn(12);

        DemoDataSeeder seeder = mock(DemoDataSeeder.class);
        P5Sidecar sidecar = mock(P5Sidecar.class);
        new DemoResetRunner(jdbc, seeder, sidecar).run("RJ001", 2);
        verify(seeder).ensureIdentitySeed(2);
        verify(seeder).ensureP2Seed(2);
        verify(seeder).ensureP3Seed(2);
        verify(seeder).ensureP4Seed(2);
        verify(seeder).ensureP5Seed(2);
        verify(sidecar).reset(2);
        assertTrue(sqls.indexOf("DELETE FROM ops.alert_event") < sqls.indexOf("DELETE FROM ops.alert_shield_rule"));
        assertTrue(sqls.indexOf("DELETE FROM ops.mon_task") < sqls.indexOf("DELETE FROM ops.mon_plugin_release"));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.flow_def")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.survey_followup")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.log_clean_rule")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.agent_run")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.vis_datasource")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.gw_access_log")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.offboard_record")));

        assertTrue(sqls.stream().anyMatch(s -> s.contains("paused = true")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.sys_session")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("ops.sys_group") && s.contains("deleted = true")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("DELETE FROM ops.sys_group_member")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("sys_space")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("reset_status = 'SUCCESS'")));
        assertTrue(sqls.stream().anyMatch(s -> s.contains("paused = false")));
    }

    @Test
    @SuppressWarnings("unchecked")
    void keepsPausedOnBaselineFailure() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        List<String> sqls = new ArrayList<>();
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
            sqls.add(inv.getArgument(0));
            return 1;
        });
        when(jdbc.update(anyString())).thenAnswer(inv -> {
            sqls.add(inv.getArgument(0));
            return 1;
        });
        when(jdbc.query(anyString(), any(ResultSetExtractor.class))).thenReturn(2);
        when(jdbc.queryForObject(anyString(), eq(Integer.class))).thenReturn(0);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any())).thenReturn(0);

        new DemoResetRunner(jdbc, mock(DemoDataSeeder.class), mock(P5Sidecar.class)).run("RJ002", 2);

        assertTrue(sqls.stream().anyMatch(s -> s.contains("FAILED")));
        assertTrue(sqls.stream().noneMatch(s -> s.contains("reset_status = 'SUCCESS'")));
    }

    @Test
    void sha256IsStable() {
        assertEquals(DemoResetService.sha256("abc"), DemoResetService.sha256("abc"));
        assertEquals(64, DemoResetService.sha256("abc").length());
    }
}
