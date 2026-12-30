package com.centralops.common;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class SeqSupport {
    private final JdbcTemplate jdbc;

    public SeqSupport(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public long next(String key) {
        Integer updated = jdbc.update(
                """
                UPDATE ops.sys_sequence
                SET next_val = next_val + 1, updated_at = now(), row_version = row_version + 1
                WHERE seq_key = ?
                """,
                key);
        if (updated == 0) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_sequence (seq_key, next_val, reset_epoch)
                    VALUES (?, 2, 1)
                    ON CONFLICT (seq_key) DO NOTHING
                    """,
                    key);
        }
        Long val = jdbc.queryForObject(
                "SELECT next_val - 1 FROM ops.sys_sequence WHERE seq_key = ?", Long.class, key);
        return val == null ? 1L : val;
    }

    public String nextId(String prefix, String key, int width) {
        return prefix + String.format("%0" + width + "d", next(key));
    }
}
