package com.centralops.gateway;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
    private HttpServer upstream;
    private GatewayProxy gateway;
    private int upstreamPort;
    private int gatewayPort;

    @BeforeEach
    void setUp() throws IOException {
        AtomicReference<String> seenCookie = new AtomicReference<>();
        AtomicReference<String> seenEpoch = new AtomicReference<>();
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
        upstream.start();
        upstreamPort = upstream.getAddress().getPort();

        this.seenCookie = seenCookie;
        this.seenEpoch = seenEpoch;
        gateway = new GatewayProxy("127.0.0.1", 0, "http://127.0.0.1:" + upstreamPort);
        gateway.start();
        gatewayPort = gateway.port();
    }

    private AtomicReference<String> seenCookie;
    private AtomicReference<String> seenEpoch;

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
        HttpResponse<String> res = get("/gateway/health", null, null);
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("\"role\":\"gateway\""));
    }

    @Test
    void proxiesHealthAndPassesHeaders() throws Exception {
        HttpResponse<String> res = get("/api/v1/health", "OPS_SID=demo-sid", "7");
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("\"status\":\"UP\""));
        assertEquals("yes", res.headers().firstValue("X-Upstream").orElse(null));
        assertEquals("OPS_SID=demo-sid", seenCookie.get());
        assertEquals("7", seenEpoch.get());
    }

    @Test
    void proxiesCookieBusinessRequest() throws Exception {
        HttpResponse<String> res = get("/api/v1/auth/me", "OPS_SID=abc", null);
        assertEquals(200, res.statusCode());
        assertTrue(res.body().contains("admin01"));
        assertEquals("OPS_SID=abc", seenCookie.get());
    }

    private HttpResponse<String> get(String path, String cookie, String epoch) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + gatewayPort + path))
                .timeout(Duration.ofSeconds(5))
                .GET();
        if (cookie != null) {
            b.header("Cookie", cookie);
        }
        if (epoch != null) {
            b.header("X-Reset-Epoch", epoch);
        }
        return HttpClient.newHttpClient().send(b.build(), HttpResponse.BodyHandlers.ofString());
    }
}
