package com.centralops.sys;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.stubbing.Answer;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

class DemoDataSeederIdempotentTest {
    @Test
    void seedSqlIsConflictSafeForUpgradePath() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        when(passwords.encode(anyString())).thenReturn("hash");

        List<String> sqls = new ArrayList<>();
        Answer<Integer> capture = invocation -> {
            Object first = invocation.getArgument(0);
            if (first instanceof String sql) {
                sqls.add(sql);
            }
            return 0;
        };
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(capture);
        when(jdbc.update(anyString())).thenAnswer(capture);
        when(jdbc.queryForList(anyString())).thenReturn(List.of());
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(List.of());

        DemoP3Seeder p3 = mock(DemoP3Seeder.class);
        DemoP4Seeder p4 = mock(DemoP4Seeder.class);
        DemoP5Seeder p5 = mock(DemoP5Seeder.class);
        new DemoDataSeeder(jdbc, passwords, "secret", p3, p4, p5).run(new DefaultApplicationArguments());

        assertTrue(sqls.stream().anyMatch(s -> s.contains("sys_role") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("cmdb_relation") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("P000100") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("P000101") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("WANGLEI") && s.contains("WAIT_ENTRY")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("P000017") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("sys_user") && s.contains("can_handle_entry")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("sys_space") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().anyMatch(s -> s.contains("SPACE-001") && s.contains("ON CONFLICT")), sqls.toString());
        assertTrue(sqls.stream().noneMatch(s -> s.contains("COUNT(*) FROM ops.sys_role")), "must not short-circuit on existing roles");
        org.mockito.Mockito.verify(p3).ensureP3Seed(1);
        org.mockito.Mockito.verify(p4).ensureP4Seed(1);
        org.mockito.Mockito.verify(p5).ensureP5Seed(1);
    }
}
