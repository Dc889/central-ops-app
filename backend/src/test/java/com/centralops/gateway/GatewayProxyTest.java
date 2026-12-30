package com.centralops.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class GatewayProxyTest {
    private static final String INTERNAL = "unit-test-internal-token-9f3a";

    private HttpServer upstream;
    private GatewayProxy gateway;
    private int gatewayPort;
    private AtomicReference<String> seenCookie;
    private AtomicReference<String> seenEpoch;
    private AtomicReference<String> seenInternal;
    private AtomicReference<String> seenAppCode;

    @BeforeEach
    void setUp() throws IOException {
        seenCookie = new AtomicReference<>();
        seenEpoch = new AtomicReference<>();
        seenInternal = new AtomicReference<>();
        seenAppCode = new AtomicReference<>();
        upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        upstream.createContext("/api/v1/health", exchange -> {
            seenCookie.set(exchange.getRequestHeaders().getFirst("Cookie"));
            seenEpoch.set(exchange.getRequestHeaders().getFirst("X-Reset-Epoch"));
            byte[] body = "{\"code\":\"OK\",\"data\":{\"status\":\"UP\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("X-Upstream", "yes");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        upstream.createContext("/api/v1/auth/me", exchange -> {
            seenCookie.set(exchange.getRequestHeaders().getFirst("Cookie"));
            byte[] body = "{\"code\":\"OK\",\"data\":{\"user_id\":\"admin01\"}}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        upstream.createContext("/open/hosts", exchange -> {
            seenInternal.set(exchange.getRequestHeaders().getFirst(GatewayInternalToken.HEADER));
            seenAppCode.set(exchange.getRequestHeaders().getFirst("X-App-Code"));
            String provided = exchange.getRequestHeaders().getFirst(GatewayInternalToken.HEADER);
            if (!INTERNAL.equals(provided)) {
                byte[] denied = "{\"code\":\"FORBIDDEN\"}".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(403, denied.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(denied);
                }
                return;
            }
            byte[] body = ("{\"code\":\"OK\",\"message\":\"成功\",\"data\":{\"items\":["
                    + "{\"ci_id\":\"HOST000001\",\"hostname\":\"gpu-a01\",\"device_model\":\"G1\","
                    + "\"biz_id\":\"BIZ-001\",\"run_status\":\"ONLINE\"}]},\"errors\":[],"
                    + "\"request_id\":\"x\",\"server_time\":\"2026-12-30T00:00:00.000+08:00\"}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        upstream.start();
        int upstreamPort = upstream.getAddress().getPort();
        gateway = new GatewayProxy(
                "127.0.0.1",
                0,
                "http://127.0.0.1:" + upstreamPort,
                "mock-verifier",
                "mock-gateway-secret",
                INTERNAL);
        gateway.start();
        gatewayPort = gateway.port();
    }

    @AfterEach
    void tearDown() {
        if (gateway != null) {
            gateway.close();
        }
        if (upstream != null) {
            upstream.stop(0);
        }
    }

    @Test
    void localHealthDoesNotHitUpstream() throws Exception {
        HttpResponse<String> res = get("/gateway/health", null, null, null, null);
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("\"role\":\"gateway\""));
    }

    @Test
    void proxiesHealthAndPassesHeaders() throws Exception {
        HttpResponse<String> res = get("/api/v1/health", "OPS_SID=demo-sid", "7", null, null);
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("\"status\":\"UP\""));
        assertEquals("yes", res.headers().firstValue("X-Upstream").orElse(null));
        assertEquals("OPS_SID=demo-sid", seenCookie.get());
        assertEquals("7", seenEpoch.get());
    }

    @Test
    void proxiesCookieBusinessRequest() throws Exception {
        HttpResponse<String> res = get("/api/v1/auth/me", "OPS_SID=abc", null, null, null);
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("admin01"));
        assertEquals("OPS_SID=abc", seenCookie.get());
    }

    @Test
    void gatewayRequiresCredentials() throws Exception {
        HttpResponse<String> anonym = get("/gw/hosts", null, null, null, null);
        assertEquals(401, anonym.statusCode());

        HttpResponse<String> invalid = get("/gw/hosts", null, null, "bad", "bad");
        assertEquals(401, invalid.statusCode());

        HttpResponse<String> ambiguous = request(
                "GET", "/gw/hosts", null, null, "mock-verifier", "mock-gateway-secret", "token");
        assertEquals(400, ambiguous.statusCode());
        assertTrue(ambiguous.body().contains("CRED_AMBIGUOUS"));
    }

    @Test
    void gatewayForwardsHostsWithRandomInternalToken() throws Exception {
        HttpResponse<String> res = get("/gw/hosts?ci_id=HOST000001", null, null, "mock-verifier", "mock-gateway-secret");
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("HOST000001"));
        assertEquals(INTERNAL, seenInternal.get());
        assertNotEquals("1", seenInternal.get());
        assertEquals(null, seenAppCode.get());
    }

    @Test
    void gatewayRejectsUnsupportedMethod() throws Exception {
        HttpResponse<String> res = request(
                "POST", "/gw/hosts", null, null, "mock-verifier", "mock-gateway-secret", null);
        assertEquals(405, res.statusCode());
        assertTrue(res.body().contains("METHOD_NOT_ALLOWED"));
    }

    private HttpResponse<String> get(String path, String cookie, String epoch, String appCode, String appSecret)
            throws Exception {
        return request("GET", path, cookie, epoch, appCode, appSecret, null);
    }

    private HttpResponse<String> request(
            String method,
            String path,
            String cookie,
            String epoch,
            String appCode,
            String appSecret,
            String userToken)
            throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + gatewayPort + path))
                .timeout(Duration.ofSeconds(5))
                .method(method, HttpRequest.BodyPublishers.noBody());
        if (cookie != null) {
            b.header("Cookie", cookie);
        }
        if (epoch != null) {
            b.header("X-Reset-Epoch", epoch);
        }
        if (appCode != null) {
            b.header("X-App-Code", appCode);
        }
        if (appSecret != null) {
            b.header("X-App-Secret", appSecret);
        }
        if (userToken != null) {
            b.header("X-User-Token", userToken);
        }
        return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.ofString());
    }
}
