package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.DateTimes;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final SessionService sessions;
    private final String env;

    public AuthService(
            JdbcTemplate jdbc,
            PasswordEncoder passwords,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.sessions = sessions;
        this.env = env;
    }

    @Transactional
    public Map<String, Object> login(String username, String password, HttpServletRequest request, HttpServletResponse response) {
        if (username == null || username.isBlank() || password == null || password.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        String normalized = username.trim().toLowerCase();
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT user_id, password_hash, status, auth_epoch
                FROM ops.sys_user
                WHERE username = ? AND deleted = false
                """,
                normalized);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.LOGIN_FAILED);
        }
        Map<String, Object> user = rows.getFirst();
        if (!"ACTIVE".equals(user.get("status"))) {
            throw new ApiException(ErrorCode.LOGIN_FAILED);
        }
        String hash = (String) user.get("password_hash");
        if (hash == null || !passwords.matches(password, hash)) {
            throw new ApiException(ErrorCode.LOGIN_FAILED);
        }
        String userId = (String) user.get("user_id");
        int authEpoch = ((Number) user.get("auth_epoch")).intValue();
        List<String> roles = jdbc.query(
                """
                SELECT role_code FROM ops.sys_user_role
                WHERE user_id = ? AND deleted = false
                ORDER BY role_code
                """,
                (rs, i) -> rs.getString(1),
                userId);
        SessionService.LoginResult issued = sessions.issueBusinessSession(userId, roles, authEpoch, request, response);
        var now = DateTimes.now();
        jdbc.update(
                """
                UPDATE ops.sys_user
                SET last_login_at = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ?
                """,
                now, now, userId, userId);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user_id", issued.userId());
        data.put("roles", issued.roles());
        data.put("expire_at", DateTimes.formatApi(issued.expireAt()));
        return data;
    }

    public Map<String, Object> me(UserPrincipal user) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user_id", user.userId());
        data.put("person_id", user.personId());
        data.put("name", user.name());
        data.put("roles", user.roles());
        data.put("can_handle_entry", user.canHandleEntry());
        data.put("menus", MenuCatalog.menusFor(user));
        data.put("perms", MenuCatalog.permsFor(user));
        data.put("env", env);
        data.put("reset_epoch", user.resetEpoch());
        return data;
    }

    @Transactional
    public Map<String, Object> logout(HttpServletRequest request, HttpServletResponse response) {
        sessions.revokeCurrent(request, response);
        return Map.of("ok", true);
    }
}
