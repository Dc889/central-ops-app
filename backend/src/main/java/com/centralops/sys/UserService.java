package com.centralops.sys;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import com.centralops.common.PageSupport;
import com.centralops.common.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final Set<String> SORT_FIELDS = Set.of("updated_at", "user_id", "username", "status");
    private static final Set<String> VALID_ROLES = Set.of("R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8");
    private static final Set<String> OPTION_PURPOSES =
            Set.of("HANDLER", "APPLICANT", "MAINTAINER", "APP_OWNER", "ALERT_ASSIGNEE", "ANY");

    private final JdbcTemplate jdbc;
    private final AuditService audits;
    private final SessionService sessions;

    public UserService(JdbcTemplate jdbc, AuditService audits, SessionService sessions) {
        this.jdbc = jdbc;
        this.audits = audits;
        this.sessions = sessions;
    }

    public Map<String, Object> listUsers(
            Integer page,
            Integer pageSize,
            String keyword,
            String sort,
            String status,
            String roleCode) {
        int pageNo = PageSupport.page(page);
        int size = PageSupport.pageSize(pageSize);
        PageSupport.SortSpec sortSpec = PageSupport.parseSort(sort, SORT_FIELDS, "updated_at", "desc");

        StringBuilder where = new StringBuilder(" WHERE u.deleted = false ");
        List<Object> args = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            where.append(" AND (lower(u.username) LIKE ? OR lower(p.name) LIKE ? OR lower(u.user_id) LIKE ?) ");
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
        }
        if (status != null && !status.isBlank()) {
            where.append(" AND u.status = ? ");
            args.add(status);
        }
        if (roleCode != null && !roleCode.isBlank()) {
            where.append(
                    """
                     AND EXISTS (
                        SELECT 1 FROM ops.sys_user_role ur
                        WHERE ur.user_id = u.user_id AND ur.deleted = false AND ur.role_code = ?
                     )
                    """);
            args.add(roleCode);
        }

        String orderExpr = switch (sortSpec.field()) {
            case "user_id" -> "u.user_id";
            case "username" -> "u.username";
            case "status" -> "u.status";
            default -> "u.updated_at";
        };
        String orderBy = " ORDER BY " + orderExpr + " " + sortSpec.dir() + ", u.user_id ASC ";

        Integer total = jdbc.queryForObject(
                "SELECT COUNT(*) FROM ops.sys_user u JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false "
                        + where,
                Integer.class,
                args.toArray());
        int safeTotal = total == null ? 0 : total;
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((pageNo - 1) * size);
        List<Map<String, Object>> items = jdbc.query(
                """
                SELECT u.user_id, u.person_id, u.username, u.email, u.dept_id, u.status,
                       u.auth_epoch, u.reassigned_epoch, u.can_handle_entry, u.last_login_at,
                       u.row_version, u.updated_at, p.name
                FROM ops.sys_user u
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                """
                        + where + orderBy + " LIMIT ? OFFSET ?",
                (rs, i) -> toUserRow(rs.getString("user_id"), mapUser(rs)),
                pageArgs.toArray());
        return PageSupport.pageData(items, safeTotal, pageNo, size);
    }

    public Map<String, Object> getUser(String userId) {
        List<Map<String, Object>> rows = jdbc.query(
                """
                SELECT u.user_id, u.person_id, u.username, u.email, u.dept_id, u.status,
                       u.auth_epoch, u.reassigned_epoch, u.can_handle_entry, u.last_login_at,
                       u.row_version, u.updated_at, p.name
                FROM ops.sys_user u
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE u.user_id = ? AND u.deleted = false
                """,
                (rs, i) -> mapUser(rs),
                userId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return toUserRow(userId, rows.getFirst());
    }

    public List<Map<String, Object>> listOptions(String purpose, String ticketType, String keyword) {
        if (purpose == null || purpose.isBlank() || !OPTION_PURPOSES.contains(purpose)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if ("APPLICANT".equals(purpose) && (ticketType == null || ticketType.isBlank())) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        StringBuilder sql = new StringBuilder(
                """
                SELECT u.user_id, p.name, p.emp_no, c.company_name
                FROM ops.sys_user u
                JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                LEFT JOIN ops.cmdb_company c ON c.company_id = p.company_id AND c.deleted = false
                WHERE u.deleted = false AND u.status = 'ACTIVE'
                """);
        List<Object> args = new ArrayList<>();
        if ("HANDLER".equals(purpose)) {
            sql.append(" AND u.can_handle_entry = true ");
        }
        String kw = keyword == null ? "" : keyword.trim().toLowerCase();
        if (!kw.isEmpty()) {
            sql.append(" AND (lower(p.name) LIKE ? OR lower(u.user_id) LIKE ?) ");
            args.add("%" + kw + "%");
            args.add("%" + kw + "%");
        }
        sql.append(" ORDER BY p.name, u.user_id ");
        return jdbc.query(
                sql.toString(),
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    String company = rs.getString("company_name");
                    String empNo = rs.getString("emp_no");
                    String label = rs.getString("name") + "（" + empNo + (company == null ? "" : "，" + company) + "）";
                    row.put("user_id", rs.getString("user_id"));
                    row.put("label", label);
                    return row;
                },
                args.toArray());
    }

    @Transactional
    public Map<String, Object> createUser(
            String personId, List<String> roles, String deptId, UserPrincipal operator, HttpServletRequest request) {
        if (personId == null || personId.isBlank() || roles == null || roles.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        validateRoleSet(roles);
        List<Map<String, Object>> persons = jdbc.queryForList(
                """
                SELECT person_id, email, user_id, presence_status
                FROM ops.cmdb_person
                WHERE person_id = ? AND deleted = false
                """,
                personId);
        if (persons.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> person = persons.getFirst();
        if (person.get("user_id") != null) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        if ("OFFBOARDED".equals(person.get("presence_status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        String email = (String) person.get("email");
        String userId = deriveUserId(email, personId);
        int epoch = sessions.currentResetEpoch();
        OffsetDateTime now = OffsetDateTime.now(TZ);
        jdbc.update(
                """
                INSERT INTO ops.sys_user (
                    user_id, person_id, username, email, dept_id, status, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, 'PENDING_ACTIVE', ?, ?, ?)
                """,
                userId, personId, userId, email, blankToNull(deptId), epoch, operator.userId(), operator.userId());
        for (String role : roles) {
            jdbc.update(
                    """
                    INSERT INTO ops.sys_user_role (user_id, role_code, reset_epoch, created_by, updated_by)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    userId, role, epoch, operator.userId(), operator.userId());
        }
        jdbc.update(
                """
                UPDATE ops.cmdb_person
                SET user_id = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE person_id = ?
                """,
                userId, now, operator.userId(), personId);
        String activationId = "ACT-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        jdbc.update(
                """
                INSERT INTO ops.sys_activation (
                    activation_id, user_id, token_digest, expire_at, status, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, 'ISSUED', ?, ?, ?)
                """,
                activationId,
                userId,
                SessionService.sha256(UUID.randomUUID().toString()),
                now.plusDays(3),
                epoch,
                operator.userId(),
                operator.userId());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user_id", userId);
        data.put("status", "PENDING_ACTIVE");
        audits.success(operator, "USER", userId, "CREATE", Map.of("roles", roles), request);
        return data;
    }

    @Transactional
    public Map<String, Object> disableUser(
            String userId, Integer rowVersion, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (operator.userId().equals(userId)) {
            throw new ApiException(ErrorCode.SELF_DISABLE);
        }
        Map<String, Object> user = lockUser(userId);
        if (!"ACTIVE".equals(user.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        assertRowVersion(user, rowVersion);
        if (isLastActiveAdmin(userId)) {
            throw new ApiException(ErrorCode.LAST_ADMIN);
        }
        OffsetDateTime now = OffsetDateTime.now(TZ);
        int updated = jdbc.update(
                """
                UPDATE ops.sys_user
                SET status = 'DISABLED', auth_epoch = auth_epoch + 1, updated_at = ?, updated_by = ?,
                    row_version = row_version + 1
                WHERE user_id = ? AND row_version = ? AND deleted = false
                """,
                now, operator.userId(), userId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        jdbc.update(
                """
                UPDATE ops.sys_session
                SET revoked_at = ?, updated_at = ?, row_version = row_version + 1
                WHERE user_id = ? AND revoked_at IS NULL AND deleted = false
                """,
                now, now, userId);
        jdbc.update(
                """
                UPDATE ops.sys_activation
                SET status = 'REVOKED', updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND status = 'ISSUED' AND deleted = false
                """,
                now, operator.userId(), userId);
        Map<String, Object> data = mutationResult(userId, "DISABLED", rowVersion + 1);
        audits.success(operator, "USER", userId, "DISABLE", data, request);
        return data;
    }

    @Transactional
    public Map<String, Object> enableUser(
            String userId, Integer rowVersion, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> user = lockUser(userId);
        if (!"DISABLED".equals(user.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        assertRowVersion(user, rowVersion);
        int authEpoch = ((Number) user.get("auth_epoch")).intValue();
        int reassigned = ((Number) user.get("reassigned_epoch")).intValue();
        if (reassigned < authEpoch) {
            throw new ApiException(ErrorCode.REASSIGN_PENDING);
        }
        String presence = jdbc.query(
                "SELECT presence_status FROM ops.cmdb_person WHERE person_id = ? AND deleted = false",
                rs -> rs.next() ? rs.getString(1) : null,
                user.get("person_id"));
        if ("OFFBOARDED".equals(presence)) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        boolean hasPassword = user.get("password_hash") != null;
        String nextStatus = hasPassword ? "ACTIVE" : "PENDING_ACTIVE";
        OffsetDateTime now = OffsetDateTime.now(TZ);
        int updated = jdbc.update(
                """
                UPDATE ops.sys_user
                SET status = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND row_version = ? AND deleted = false
                """,
                nextStatus, now, operator.userId(), userId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        if (!hasPassword) {
            issueActivation(userId, operator.userId());
        }
        Map<String, Object> data = mutationResult(userId, nextStatus, rowVersion + 1);
        audits.success(operator, "USER", userId, "ENABLE", data, request);
        return data;
    }

    @Transactional
    public Map<String, Object> resendActivation(String userId, UserPrincipal operator, HttpServletRequest request) {
        Map<String, Object> user = lockUser(userId);
        if (!"PENDING_ACTIVE".equals(user.get("status"))) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }
        OffsetDateTime now = OffsetDateTime.now(TZ);
        jdbc.update(
                """
                UPDATE ops.sys_activation
                SET status = 'REVOKED', updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND status = 'ISSUED' AND deleted = false
                """,
                now, operator.userId(), userId);
        Map<String, Object> issued = issueActivation(userId, operator.userId());
        audits.success(operator, "USER", userId, "RESEND_ACTIVATION", issued, request);
        return issued;
    }

    @Transactional
    public Map<String, Object> setRoles(
            String userId, Integer rowVersion, List<String> roles, UserPrincipal operator, HttpServletRequest request) {
        if (rowVersion == null || roles == null || roles.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        validateRoleSet(roles);
        Map<String, Object> user = lockUser(userId);
        assertRowVersion(user, rowVersion);
        boolean wasAdmin = hasRole(userId, "R1");
        boolean willBeAdmin = roles.contains("R1");
        if (wasAdmin && !willBeAdmin) {
            if (operator.userId().equals(userId)) {
                throw new ApiException(ErrorCode.SELF_DISABLE);
            }
            if (isLastActiveAdmin(userId)) {
                throw new ApiException(ErrorCode.LAST_ADMIN);
            }
        }
        OffsetDateTime now = OffsetDateTime.now(TZ);
        int epoch = sessions.currentResetEpoch();
        jdbc.update(
                """
                UPDATE ops.sys_user_role
                SET deleted = true, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND deleted = false
                """,
                now, operator.userId(), userId);
        for (String role : roles) {
            Integer existing = jdbc.query(
                    """
                    SELECT 1 FROM ops.sys_user_role WHERE user_id = ? AND role_code = ?
                    """,
                    rs -> rs.next() ? 1 : null,
                    userId,
                    role);
            if (existing == null) {
                jdbc.update(
                        """
                        INSERT INTO ops.sys_user_role (user_id, role_code, reset_epoch, created_by, updated_by)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        userId, role, epoch, operator.userId(), operator.userId());
            } else {
                jdbc.update(
                        """
                        UPDATE ops.sys_user_role
                        SET deleted = false, updated_at = ?, updated_by = ?, row_version = row_version + 1
                        WHERE user_id = ? AND role_code = ?
                        """,
                        now, operator.userId(), userId, role);
            }
        }
        int updated = jdbc.update(
                """
                UPDATE ops.sys_user
                SET updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND row_version = ? AND deleted = false
                """,
                now, operator.userId(), userId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user_id", userId);
        data.put("roles", List.copyOf(roles));
        data.put("row_version", rowVersion + 1);
        audits.success(operator, "USER", userId, "SET_ROLES", data, request);
        return data;
    }

    @Transactional
    public Map<String, Object> setEntryQualification(
            String userId,
            Integer rowVersion,
            Boolean canHandleEntry,
            UserPrincipal operator,
            HttpServletRequest request) {
        if (rowVersion == null || canHandleEntry == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        Map<String, Object> user = lockUser(userId);
        assertRowVersion(user, rowVersion);
        OffsetDateTime now = OffsetDateTime.now(TZ);
        int updated = jdbc.update(
                """
                UPDATE ops.sys_user
                SET can_handle_entry = ?, updated_at = ?, updated_by = ?, row_version = row_version + 1
                WHERE user_id = ? AND row_version = ? AND deleted = false
                """,
                canHandleEntry, now, operator.userId(), userId, rowVersion);
        if (updated == 0) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user_id", userId);
        data.put("can_handle_entry", canHandleEntry);
        data.put("row_version", rowVersion + 1);
        audits.success(operator, "USER", userId, "SET_ENTRY_QUALIFICATION", data, request);
        return data;
    }

    private Map<String, Object> issueActivation(String userId, String operatorId) {
        OffsetDateTime now = OffsetDateTime.now(TZ);
        String activationId = "ACT-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        OffsetDateTime expireAt = now.plusDays(3);
        jdbc.update(
                """
                INSERT INTO ops.sys_activation (
                    activation_id, user_id, token_digest, expire_at, status, reset_epoch, created_by, updated_by
                ) VALUES (?, ?, ?, ?, 'ISSUED', ?, ?, ?)
                """,
                activationId,
                userId,
                SessionService.sha256(UUID.randomUUID().toString()),
                expireAt,
                sessions.currentResetEpoch(),
                operatorId,
                operatorId);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("activation_id", activationId);
        data.put("expire_at", expireAt);
        return data;
    }

    private Map<String, Object> lockUser(String userId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT user_id, person_id, status, auth_epoch, reassigned_epoch, row_version, password_hash
                FROM ops.sys_user
                WHERE user_id = ? AND deleted = false
                FOR UPDATE
                """,
                userId);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        return rows.getFirst();
    }

    private boolean isLastActiveAdmin(String excludeUserId) {
        Integer count = jdbc.queryForObject(
                """
                SELECT COUNT(DISTINCT u.user_id)
                FROM ops.sys_user u
                JOIN ops.sys_user_role ur ON ur.user_id = u.user_id AND ur.deleted = false AND ur.role_code = 'R1'
                WHERE u.deleted = false AND u.status = 'ACTIVE' AND u.user_id <> ?
                """,
                Integer.class,
                excludeUserId);
        return count == null || count == 0;
    }

    private boolean hasRole(String userId, String role) {
        Integer hit = jdbc.query(
                """
                SELECT 1 FROM ops.sys_user_role
                WHERE user_id = ? AND role_code = ? AND deleted = false
                """,
                rs -> rs.next() ? 1 : null,
                userId,
                role);
        return hit != null;
    }

    private static void validateRoleSet(List<String> roles) {
        if (roles.stream().anyMatch(r -> !VALID_ROLES.contains(r))) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        if (roles.contains("R8") && roles.size() > 1) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
    }

    private static void assertRowVersion(Map<String, Object> user, int expected) {
        int actual = ((Number) user.get("row_version")).intValue();
        if (actual != expected) {
            throw new ApiException(ErrorCode.VERSION_CONFLICT);
        }
    }

    private Map<String, Object> toUserRow(String userId, Map<String, Object> base) {
        List<String> roles = jdbc.query(
                """
                SELECT role_code FROM ops.sys_user_role
                WHERE user_id = ? AND deleted = false
                ORDER BY role_code
                """,
                (rs, i) -> rs.getString(1),
                userId);
        Map<String, Object> row = new LinkedHashMap<>(base);
        row.put("roles", roles);
        return row;
    }

    private static Map<String, Object> mapUser(java.sql.ResultSet rs) throws java.sql.SQLException {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("user_id", rs.getString("user_id"));
        row.put("person_id", rs.getString("person_id"));
        row.put("username", rs.getString("username"));
        row.put("email", rs.getString("email"));
        row.put("dept_id", rs.getString("dept_id"));
        row.put("status", rs.getString("status"));
        row.put("auth_epoch", rs.getInt("auth_epoch"));
        row.put("reassigned_epoch", rs.getInt("reassigned_epoch"));
        row.put("can_handle_entry", rs.getBoolean("can_handle_entry"));
        row.put("last_login_at", rs.getObject("last_login_at"));
        row.put("row_version", rs.getInt("row_version"));
        row.put("updated_at", rs.getObject("updated_at"));
        row.put("name", rs.getString("name"));
        return row;
    }

    private static Map<String, Object> mutationResult(String id, String status, int rowVersion) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("status", status);
        data.put("row_version", rowVersion);
        return data;
    }

    private static String deriveUserId(String email, String personId) {
        if (email != null && email.contains("@")) {
            return email.substring(0, email.indexOf('@')).toLowerCase();
        }
        return personId.toLowerCase();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }
}
