package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SessionService {
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final int IDLE_HOURS = 8;

    private final JdbcTemplate jdbc;

    public SessionService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public int currentResetEpoch() {
        Integer epoch = jdbc.query(
                "SELECT reset_epoch FROM demo_ctl.demo_control WHERE ctrl_id = 'DEFAULT' AND deleted = false",
                rs -> rs.next() ? rs.getInt(1) : null);
        return epoch == null ? 1 : epoch;
    }

    public boolean isPaused() {
        Boolean paused = jdbc.query(
                "SELECT paused FROM demo_ctl.demo_control WHERE ctrl_id = 'DEFAULT' AND deleted = false",
                rs -> rs.next() ? rs.getBoolean(1) : null);
        return Boolean.TRUE.equals(paused);
    }

    public UserPrincipal resolve(HttpServletRequest request) {
        return resolveKind(request, AuthSupport.COOKIE, "BUSINESS");
    }

    public UserPrincipal resolveConsole(HttpServletRequest request) {
        return resolveKind(request, AuthSupport.CONSOLE_COOKIE, "CONSOLE");
    }

    private UserPrincipal resolveKind(HttpServletRequest request, String cookieName, String kind) {
        String raw = readCookie(request, cookieName);
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String digest = sha256(raw);
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT s.session_id, s.user_id, s.auth_epoch, s.expire_at, s.revoked_at,
                       u.person_id, u.can_handle_entry, u.status AS user_status, u.auth_epoch AS user_auth_epoch,
                       p.name
                FROM ops.sys_session s
                JOIN ops.sys_user u ON u.user_id = s.user_id AND u.deleted = false
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE s.session_digest = ? AND s.deleted = false AND s.session_kind = ?
                """,
                digest,
                kind);
        if (rows.isEmpty()) {
            return null;
        }
        Map<String, Object> row = rows.getFirst();
        if (row.get("revoked_at") != null) {
            return null;
        }
        OffsetDateTime expireAt = toOffsetDateTime(row.get("expire_at"));
        if (expireAt != null && expireAt.isBefore(OffsetDateTime.now(TZ))) {
            return null;
        }
        if (!"ACTIVE".equals(row.get("user_status"))) {
            return null;
        }
        int sessionEpoch = ((Number) row.get("auth_epoch")).intValue();
        int userEpoch = ((Number) row.get("user_auth_epoch")).intValue();
        if (sessionEpoch != userEpoch) {
            return null;
        }
        String userId = (String) row.get("user_id");
        List<String> roles = jdbc.query(
                """
                SELECT role_code FROM ops.sys_user_role
                WHERE user_id = ? AND deleted = false
                ORDER BY role_code
                """,
                (rs, i) -> rs.getString(1),
                userId);
        return new UserPrincipal(
                (String) row.get("session_id"),
                userId,
                (String) row.get("person_id"),
                (String) row.get("name"),
                List.copyOf(roles),
                asBoolean(row.get("can_handle_entry")),
                userEpoch,
                currentResetEpoch());
    }

    @Transactional
    public LoginResult issueBusinessSession(
            String userId, List<String> roles, int authEpoch, HttpServletRequest request, HttpServletResponse response) {
        String raw = insertSession(userId, authEpoch, "BUSINESS", request);
        Cookie cookie = new Cookie(AuthSupport.COOKIE, raw);
        cookie.setHttpOnly(true);
        cookie.setPath("/");
        cookie.setAttribute("SameSite", "Lax");
        response.addCookie(cookie);
        OffsetDateTime expireAt = OffsetDateTime.now(TZ).plusHours(IDLE_HOURS);
        return new LoginResult(userId, roles, expireAt);
    }

    @Transactional
    public void issueConsoleSession(
            String userId, int authEpoch, HttpServletRequest request, HttpServletResponse response) {
        String raw = insertSession(userId, authEpoch, "CONSOLE", request);
        Cookie cookie = new Cookie(AuthSupport.CONSOLE_COOKIE, raw);
        cookie.setHttpOnly(true);
        cookie.setPath("/api/v1/demo");
        cookie.setAttribute("SameSite", "Lax");
        response.addCookie(cookie);
    }

    private String insertSession(String userId, int authEpoch, String kind, HttpServletRequest request) {
        String sessionId = ("CONSOLE".equals(kind) ? "C" : "S") + UUID.randomUUID().toString().replace("-", "");
        String raw = UUID.randomUUID().toString();
        String digest = sha256(raw);
        OffsetDateTime expireAt = OffsetDateTime.now(TZ).plusHours(IDLE_HOURS);
        int epoch = currentResetEpoch();
        String clientIp = request.getRemoteAddr();
        jdbc.update(
                """
                INSERT INTO ops.sys_session (
                    session_id, session_digest, user_id, auth_epoch, session_kind, expire_at,
                    client_ip, created_by, updated_by, reset_epoch
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                sessionId, digest, userId, authEpoch, kind, expireAt, clientIp, userId, userId, epoch);
        return raw;
    }

    @Transactional
    public void revokeCurrent(HttpServletRequest request, HttpServletResponse response) {
        String raw = readCookie(request, AuthSupport.COOKIE);
        if (raw != null && !raw.isBlank()) {
            jdbc.update(
                    """
                    UPDATE ops.sys_session
                    SET revoked_at = ?, updated_at = ?, row_version = row_version + 1
                    WHERE session_digest = ? AND revoked_at IS NULL AND deleted = false
                    """,
                    OffsetDateTime.now(TZ), OffsetDateTime.now(TZ), sha256(raw));
        }
        Cookie cookie = new Cookie(AuthSupport.COOKIE, "");
        cookie.setHttpOnly(true);
        cookie.setPath("/");
        cookie.setMaxAge(0);
        cookie.setAttribute("SameSite", "Lax");
        response.addCookie(cookie);
    }

    public void requireCmdbRead(UserPrincipal user) {
        if (!user.hasAnyRole("R1", "R4", "R5", "R6")) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    private static String readCookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    static String sha256(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static OffsetDateTime toOffsetDateTime(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof OffsetDateTime odt) {
            return odt;
        }
        if (value instanceof Timestamp ts) {
            return ts.toInstant().atOffset(TZ);
        }
        if (value instanceof java.time.LocalDateTime ldt) {
            return ldt.atOffset(TZ);
        }
        throw new IllegalStateException("Unsupported datetime type: " + value.getClass().getName());
    }

    private static boolean asBoolean(Object value) {
        if (value instanceof Boolean b) {
            return b;
        }
        if (value instanceof Number n) {
            return n.intValue() != 0;
        }
        return false;
    }

    public record LoginResult(String userId, List<String> roles, OffsetDateTime expireAt) {}
}
