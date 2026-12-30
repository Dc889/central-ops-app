package com.centralops.p5;

import com.centralops.common.JsonSupport;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 启动内嵌 Node P5 运行时（契约逻辑与 mock/data/p5.mjs 一致），由 Java 负责鉴权、轮次与复位联动。
 */
@Component
public class P5Sidecar {
    private static final Logger LOG = LoggerFactory.getLogger(P5Sidecar.class);

    private final JdbcTemplate jdbc;
    private final JsonSupport json;
    private final int port;
    private final String token;
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();
    private final AtomicBoolean ready = new AtomicBoolean(false);
    private Process process;
    private Path workDir;

    public P5Sidecar(
            JdbcTemplate jdbc,
            JsonSupport json,
            @Value("${centralops.p5.port:18082}") int port,
            @Value("${centralops.p5.internal-token:}") String token) {
        this.jdbc = jdbc;
        this.json = json;
        this.port = port;
        if (token == null || token.isBlank()) {
            byte[] bytes = new byte[24];
            new SecureRandom().nextBytes(bytes);
            this.token = HexFormat.of().formatHex(bytes);
        } else {
            this.token = token;
        }
    }

    public String token() {
        return token;
    }

    public int port() {
        return port;
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + port;
    }

    public boolean ready() {
        return ready.get();
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() throws Exception {
        if (ready.get()) {
            return;
        }
        workDir = Files.createTempDirectory("centralops-p5-");
        copyResource("p5/p5.mjs", workDir.resolve("p5.mjs"));
        copyResource("p5/server.mjs", workDir.resolve("server.mjs"));
        String node = resolveNode();
        ProcessBuilder pb = new ProcessBuilder(node, "server.mjs")
                .directory(workDir.toFile())
                .redirectErrorStream(true);
        pb.environment().put("P5_PORT", String.valueOf(port));
        pb.environment().put("P5_INTERNAL_TOKEN", token);
        pb.environment().put("P5_EPOCH", "1");
        process = pb.start();
        Thread.ofVirtual().name("p5-sidecar-log").start(() -> {
            try (InputStream in = process.getInputStream()) {
                in.transferTo(System.out);
            } catch (IOException ignored) {
            }
        });
        waitHealthy();
        bootstrap(currentEpoch());
        ready.set(true);
        LOG.info("P5 sidecar ready on {}", baseUrl());
    }

    public synchronized void reset(int epoch) {
        try {
            if (!ready.get()) {
                start();
            }
            postJson("/internal/reset", contextPayload(epoch));
        } catch (Exception ex) {
            throw new IllegalStateException("P5 sidecar reset failed", ex);
        }
    }

    private int currentEpoch() {
        Integer epoch = jdbc.query(
                "SELECT reset_epoch FROM demo_ctl.demo_control WHERE ctrl_id = 'DEFAULT' AND deleted = false",
                rs -> rs.next() ? rs.getInt(1) : 1);
        return epoch == null ? 1 : epoch;
    }

    private void bootstrap(int epoch) throws Exception {
        postJson("/internal/bootstrap", contextPayload(epoch));
    }

    private Map<String, Object> contextPayload(int epoch) {
        Map<String, Object> users = new LinkedHashMap<>();
        jdbc.query(
                """
                SELECT u.user_id, u.person_id, p.name AS display_name, u.status,
                       COALESCE((SELECT string_agg(r.role_code, ',' ORDER BY r.role_code)
                                 FROM ops.sys_user_role r
                                WHERE r.user_id = u.user_id AND r.deleted = false), '') AS roles
                FROM ops.sys_user u
                LEFT JOIN ops.cmdb_person p ON p.person_id = u.person_id AND p.deleted = false
                WHERE u.deleted = false
                """,
                (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    String id = rs.getString("user_id");
                    List<String> roles = java.util.Arrays.stream(rs.getString("roles").split(","))
                            .filter(s -> !s.isBlank())
                            .toList();
                    Map<String, Object> u = new LinkedHashMap<>();
                    u.put("user_id", id);
                    u.put("person_id", rs.getString("person_id"));
                    u.put("name", rs.getString("display_name") == null ? id : rs.getString("display_name"));
                    u.put("roles", roles);
                    u.put("status", rs.getString("status"));
                    users.put(id, u);
                });
        List<Map<String, Object>> biz = jdbc.query(
                """
                SELECT biz_id, biz_name, biz_level
                FROM ops.cmdb_biz WHERE deleted = false ORDER BY biz_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("biz_id", rs.getString("biz_id"));
                    row.put("biz_name", rs.getString("biz_name"));
                    row.put("biz_level", rs.getString("biz_level"));
                    return row;
                });
        List<Map<String, Object>> cis = jdbc.query(
                """
                SELECT c.ci_id, c.ci_type, c.ci_name,
                       COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AS biz_id,
                       b.biz_name,
                       h.run_status,
                       mp.name AS primary_maintainer
                FROM ops.cmdb_ci c
                LEFT JOIN ops.cmdb_host h ON h.ci_id = c.ci_id AND h.deleted = false
                LEFT JOIN ops.v_host_biz hb ON hb.ci_id = c.ci_id
                LEFT JOIN ops.cmdb_netdev n ON n.ci_id = c.ci_id AND n.deleted = false
                LEFT JOIN ops.cmdb_service s ON s.ci_id = c.ci_id AND s.deleted = false
                LEFT JOIN ops.v_host_biz svc_biz ON svc_biz.ci_id = s.host_ci_id
                LEFT JOIN ops.cmdb_biz b ON b.biz_id = COALESCE(hb.biz_id, n.biz_id, svc_biz.biz_id) AND b.deleted = false
                LEFT JOIN ops.cmdb_maintainer m ON m.ci_id = c.ci_id AND m.deleted = false
                    AND m.status = 'ACTIVE' AND m.is_primary = true
                LEFT JOIN ops.cmdb_person mp ON mp.person_id = m.person_id AND mp.deleted = false
                WHERE c.deleted = false
                ORDER BY c.ci_id
                """,
                (rs, i) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("ci_id", rs.getString("ci_id"));
                    row.put("ci_name", rs.getString("ci_name"));
                    row.put("ci_type", rs.getString("ci_type"));
                    row.put("biz_id", rs.getString("biz_id"));
                    row.put("biz_name", rs.getString("biz_name"));
                    row.put("run_status", rs.getString("run_status"));
                    row.put("primary_maintainer", rs.getString("primary_maintainer"));
                    return row;
                });
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("epoch", epoch);
        body.put("users", users);
        body.put("biz", biz);
        body.put("cis", cis);
        return body;
    }

    private void postJson(String path, Map<String, Object> body) throws Exception {
        byte[] payload = json.write(body).getBytes(StandardCharsets.UTF_8);
        HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl() + path))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .header("X-P5-Internal-Token", token)
                .POST(HttpRequest.BodyPublishers.ofByteArray(payload))
                .build();
        HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() >= 300) {
            throw new IllegalStateException("P5 sidecar " + path + " -> " + res.statusCode() + " " + res.body());
        }
    }

    private void waitHealthy() throws Exception {
        for (int i = 0; i < 50; i++) {
            if (process != null && !process.isAlive()) {
                throw new IllegalStateException("P5 sidecar exited early");
            }
            try {
                HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl() + "/health"))
                        .timeout(Duration.ofSeconds(2))
                        .GET()
                        .build();
                HttpResponse<String> res = client.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() == 200) {
                    return;
                }
            } catch (Exception ignored) {
            }
            Thread.sleep(100);
        }
        throw new IllegalStateException("P5 sidecar failed to become healthy");
    }

    private static void copyResource(String classpath, Path target) throws IOException {
        ClassPathResource res = new ClassPathResource(classpath);
        try (InputStream in = res.getInputStream()) {
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static String resolveNode() {
        String env = System.getenv("NODE_BIN");
        if (env != null && !env.isBlank()) {
            return env;
        }
        for (String candidate : List.of("node", "/exec-daemon/node", "/usr/bin/node", "/usr/local/bin/node")) {
            try {
                Process p = new ProcessBuilder(candidate, "-v").redirectErrorStream(true).start();
                if (p.waitFor() == 0) {
                    return candidate;
                }
            } catch (Exception ignored) {
            }
        }
        throw new IllegalStateException("Node.js runtime not found for P5 sidecar");
    }

    @PreDestroy
    public void stop() {
        ready.set(false);
        if (process != null) {
            process.destroy();
            try {
                process.waitFor(3, TimeUnit.SECONDS);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
            process.destroyForcibly();
        }
        if (workDir != null) {
            try {
                Files.walk(workDir)
                        .sorted((a, b) -> b.compareTo(a))
                        .forEach(p -> {
                            try {
                                Files.deleteIfExists(p);
                            } catch (IOException ignored) {
                            }
                        });
            } catch (IOException ignored) {
            }
        }
    }
}
