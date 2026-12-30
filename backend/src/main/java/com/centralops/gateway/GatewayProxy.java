package com.centralops.gateway;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 简化网关：独立监听端口，将请求转发到核心后端，并透传 Cookie / OPS_SID、X-Reset-Epoch 等关键头。
 */
public final class GatewayProxy implements HttpHandler, AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(GatewayProxy.class);
    private static final Set<String> HOP_BY_HOP = Set.of(
            "connection",
            "keep-alive",
            "proxy-authenticate",
            "proxy-authorization",
            "te",
            "trailers",
            "transfer-encoding",
            "upgrade",
            "host",
            "content-length");

    private final String upstreamBase;
    private final HttpClient client;
    private final HttpServer server;
    private final int port;

    public GatewayProxy(String bindHost, int port, String upstreamBase) throws IOException {
        this.upstreamBase = upstreamBase.replaceAll("/+$", "");
        this.client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        this.server = HttpServer.create(new InetSocketAddress(bindHost, port), 0);
        this.port = this.server.getAddress().getPort();
        this.server.createContext("/", this);
        this.server.setExecutor(null);
    }

    public void start() {
        server.start();
        LOG.info("Simplified gateway listening on :{} → {}", port, upstreamBase);
    }

    public int port() {
        return port;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        try {
            if ("/health".equals(path) || "/gateway/health".equals(path)) {
                writeJson(exchange, 200, "{\"status\":\"UP\",\"role\":\"gateway\"}");
                return;
            }
            // 基础防护：拒绝超长路径与非法方法占位。
            if (path.length() > 2048) {
                writeJson(exchange, 414, "{\"code\":\"BAD_REQUEST\",\"message\":\"URI_TOO_LONG\"}");
                return;
            }
            proxy(exchange);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            writeJson(exchange, 503, "{\"code\":\"SERVICE_UNAVAILABLE\",\"message\":\"GATEWAY_INTERRUPTED\"}");
        } catch (Exception ex) {
            LOG.warn("Gateway proxy failed for {}", path, ex);
            writeJson(exchange, 502, "{\"code\":\"INTERNAL_ERROR\",\"message\":\"BAD_GATEWAY\"}");
        }
    }

    private void proxy(HttpExchange exchange) throws IOException, InterruptedException {
        URI requestUri = exchange.getRequestURI();
        String query = requestUri.getRawQuery();
        String target = upstreamBase + requestUri.getRawPath() + (query == null || query.isBlank() ? "" : "?" + query);

        byte[] body = exchange.getRequestMethod().equalsIgnoreCase("GET")
                        || exchange.getRequestMethod().equalsIgnoreCase("HEAD")
                        || exchange.getRequestMethod().equalsIgnoreCase("DELETE")
                ? new byte[0]
                : exchange.getRequestBody().readAllBytes();

        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(target))
                .timeout(Duration.ofSeconds(30))
                .method(
                        exchange.getRequestMethod(),
                        body.length == 0
                                ? HttpRequest.BodyPublishers.noBody()
                                : HttpRequest.BodyPublishers.ofByteArray(body));

        Headers incoming = exchange.getRequestHeaders();
        for (String name : incoming.keySet()) {
            if (name == null) {
                continue;
            }
            String lower = name.toLowerCase(Locale.ROOT);
            if (HOP_BY_HOP.contains(lower)) {
                continue;
            }
            List<String> values = incoming.get(name);
            if (values == null) {
                continue;
            }
            for (String value : values) {
                builder.header(name, value);
            }
        }

        HttpResponse<byte[]> upstream = client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
        Headers outbound = exchange.getResponseHeaders();
        upstream.headers().map().forEach((name, values) -> {
            if (name == null) {
                return;
            }
            String lower = name.toLowerCase(Locale.ROOT);
            if (HOP_BY_HOP.contains(lower)) {
                return;
            }
            for (String value : values) {
                outbound.add(name, value);
            }
        });
        byte[] responseBody = upstream.body() == null ? new byte[0] : upstream.body();
        exchange.sendResponseHeaders(upstream.statusCode(), responseBody.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(responseBody);
        }
    }

    private static void writeJson(HttpExchange exchange, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }

    /** 供单测读取上游请求体。 */
    static byte[] readAll(InputStream in) throws IOException {
        return in.readAllBytes();
    }
}
