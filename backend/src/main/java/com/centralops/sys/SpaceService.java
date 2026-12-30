package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.ErrorCode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class SpaceService {
    private final JdbcTemplate jdbc;

    public SpaceService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> listSpaces(String userId) {
        return jdbc.query(
                """
                SELECT s.space_id, s.space_name,
                       EXISTS (
                           SELECT 1 FROM ops.sys_space_member m
                           WHERE m.space_id = s.space_id AND m.user_id = ? AND m.deleted = false
                       ) AS is_member
                FROM ops.sys_space s
                WHERE s.deleted = false
                ORDER BY s.space_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("space_id", rs.getString("space_id"));
                    row.put("space_name", rs.getString("space_name"));
                    row.put("is_member", rs.getBoolean("is_member"));
                    return row;
                },
                userId);
    }

    public List<Map<String, Object>> listMembers(String spaceId) {
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.sys_space WHERE space_id = ? AND deleted = false",
                Integer.class,
                spaceId);
        if (exists == null || exists < 1) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return jdbc.query(
                """
                SELECT m.user_id, p.name
                FROM ops.sys_space_member m
                JOIN ops.sys_user u ON u.user_id = m.user_id AND u.deleted = false
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE m.space_id = ? AND m.deleted = false
                ORDER BY m.user_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("user_id", rs.getString("user_id"));
                    row.put("name", rs.getString("name"));
                    return row;
                },
                spaceId);
    }
}
