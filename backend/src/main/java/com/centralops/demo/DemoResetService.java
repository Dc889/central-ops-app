package com.centralops.demo;

import com.centralops.common.ApiException;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 演示复位编排入口：控制台登录、触发复位、查询进度；七步执行见 {@link DemoResetRunner}（FN-041）。
 */
@Service
public class DemoResetService implements DisposableBean {
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final String ADMIN = "admin01";

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final SessionService sessions;
    private final DemoResetRunner runner;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "demo-reset");
        t.setDaemon(true);
        return t;
    });

    public DemoResetService(
            JdbcTemplate jdbc,
            PasswordEncoder passwords,
            SessionService sessions,
            DemoResetRunner runner) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.sessions = sessions;
        this.runner = runner;
    }

    @Transactional
    public Map<String, Object> consoleLogin(
            String username, String password, HttpServletRequest request, HttpServletResponse response) {
        String normalized = username.trim().toLowerCase();
        if (!ADMIN.equals(normalized)) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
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
        int authEpoch = ((Number) user.get("auth_epoch")).intValue();
        sessions.issueConsoleSession(ADMIN, authEpoch, request, response);
        return Map.of("ok", true);
    }

    public Map<String, Object> currentStatus() {
        Map<String, Object> row = loadControl();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("reset_epoch", ((Number) row.get("reset_epoch")).intValue());
        data.put("paused", asBoolean(row.get("paused")));
        data.put("reset_job_id", row.get("reset_job_id"));
        data.put("step", row.get("reset_step"));
        data.put("status", row.get("reset_status"));
        data.put("diff", parseDiff(row.get("diff_json")));
        return data;
    }

    public Map<String, Object> triggerReset(HttpServletRequest request, String taskCred) {
        Map<String, Object> control = loadControl();
        String status = (String) control.get("reset_status");
        boolean retryWithCred = false;
        if ("FAILED".equals(status) && taskCred != null && !taskCred.isBlank()) {
            String digest = (String) control.get("cred_digest");
            if (digest == null || !digest.equalsIgnoreCase(sha256(taskCred))) {
                throw new ApiException(ErrorCode.FORBIDDEN);
            }
            retryWithCred = true;
        } else {
            UserPrincipal console = AuthSupport.requireConsole(request);
            requireConsoleAdmin(console);
        }
        if ("RUNNING".equals(status)) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }

        int currentEpoch = ((Number) control.get("reset_epoch")).intValue();
        // 演示写请求须带当前轮次；失败后凭任务凭据重试时轮次已推进，仍校验请求头与控制面一致。
        RequestContext.forWrite(request, true, currentEpoch);

        String resetJobId = "RJ" + UUID.randomUUID().toString().replace("-", "");
        String rawCred = UUID.randomUUID().toString().replace("-", "");
        String credDigest = sha256(rawCred);
        int newEpoch = currentEpoch + 1;
        OffsetDateTime now = OffsetDateTime.now(TZ);

        int updated = jdbc.update(
                """
                UPDATE demo_ctl.demo_control
                SET reset_epoch = ?,
                    paused = true,
                    reset_job_id = ?,
                    reset_step = 0,
                    reset_status = 'RUNNING',
                    cred_digest = ?,
                    diff_json = NULL,
                    updated_at = ?,
                    updated_by = ?,
                    row_version = row_version + 1
                WHERE ctrl_id = 'DEFAULT' AND deleted = false
                  AND reset_epoch = ?
                  AND (reset_status IS NULL OR reset_status <> 'RUNNING')
                """,
                newEpoch,
                resetJobId,
                credDigest,
                now,
                retryWithCred ? "RESET_CRED" : ADMIN,
                currentEpoch);
        if (updated != 1) {
            throw new ApiException(ErrorCode.STATE_CONFLICT);
        }

        final int epochToRun = newEpoch;
        final String jobId = resetJobId;
        executor.execute(() -> runner.run(jobId, epochToRun));

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("reset_job_id", resetJobId);
        data.put("task_cred", rawCred);
        return data;
    }

    public Map<String, Object> getProgress(String resetJobId, String taskCred) {
        Map<String, Object> row = loadControl();
        String currentJob = (String) row.get("reset_job_id");
        if (currentJob == null || !currentJob.equals(resetJobId)) {
            throw new ApiException(ErrorCode.NOT_FOUND);
        }
        String digest = (String) row.get("cred_digest");
        if (digest == null || !digest.equalsIgnoreCase(sha256(taskCred))) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        Object step = row.get("reset_step");
        data.put("step", step == null ? 0 : ((Number) step).intValue());
        data.put("status", row.get("reset_status"));
        data.put("diff", parseDiff(row.get("diff_json")));
        return data;
    }

    public void requireConsoleAdmin(UserPrincipal console) {
        if (console == null || !ADMIN.equals(console.userId())) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }
    }

    private Map<String, Object> loadControl() {
        List<Map<String, Object>> rows = jdbc.queryForList(
                """
                SELECT reset_epoch, paused, reset_job_id, reset_step, reset_status, cred_digest, diff_json
                FROM demo_ctl.demo_control
                WHERE ctrl_id = 'DEFAULT' AND deleted = false
                """);
        if (rows.isEmpty()) {
            throw new ApiException(ErrorCode.INTERNAL_ERROR);
        }
        return rows.getFirst();
    }

    private static Object parseDiff(Object raw) {
        if (raw == null) {
            return List.of();
        }
        if (raw instanceof List<?> list) {
            return list;
        }
        String text = raw.toString().trim();
        if (text.isEmpty() || "null".equals(text)) {
            return List.of();
        }
        // jsonb 经驱动常已是 List/Map；其余情况以空数组占位，避免泄露内部结构。
        return List.of();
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

    static String sha256(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @Override
    public void destroy() {
        executor.shutdownNow();
    }
}
