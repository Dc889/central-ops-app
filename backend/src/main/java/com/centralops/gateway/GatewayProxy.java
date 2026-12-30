package com.centralops.gateway;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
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
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 简化网关（:8081）：
 * <ul>
 *   <li>{@code /gw/*}：应用凭证校验后转发到上游 {@code /open/*}</li>
 *   <li>其余路径：透传 Cookie / X-Reset-Epoch 等到核心后端</li>
 * </ul>
 */
public final class GatewayProxy implements HttpHandler, AutoCloseable {
    private static final Logger LOG = LoggerFactory.getLogger(GatewayProxy.class);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSXXX");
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
            "content-length",
            "expect");
    private static final Set<String> GW_GET_PATHS = Set.of("/gw/hosts", "/gw/ping");

    private final String upstreamBase;
    private final String appCode;
    private final String appSecret;
    private final String internalToken;
    private final HttpClient client;
    private final HttpServer server;
    private final int port;

    public GatewayProxy(
            String bindHost,
            int port,
            String upstreamBase,
            String appCode,
            String appSecret,
            String internalToken)
            throws IOException {
        this.upstreamBase = upstreamBase.replaceAll("/+$", "");
        this.appCode = appCode == null ? "" : appCode;
        this.appSecret = appSecret == null ? "" : appSecret;
        this.internalToken = internalToken == null ? "" : internalToken;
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

    String internalToken() {
        return internalToken;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        try {
            if ("/health".equals(path) || "/gateway/health".equals(path)) {
                writeRaw(exchange, 200, "{\"status\":\"UP\",\"role\":\"gateway\"}");
                return;
            }
            if (path.length() > 2048) {
                writeError(exchange, 414, "BAD_REQUEST", requestId(exchange));
                return;
            }
            if (path.startsWith("/gw/") || "/gw".equals(path)) {
                handleGateway(exchange);
                return;
            }
            proxy(exchange, exchange.getRequestURI().getRawPath(), false);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            writeError(exchange, 503, "SERVICE_UNAVAILABLE", requestId(exchange));
        } catch (Exception ex) {
            LOG.warn("Gateway failed for {}", path, ex);
            writeError(exchange, 502, "INTERNAL_ERROR", requestId(exchange));
        }
    }

    private void handleGateway(HttpExchange exchange) throws IOException, InterruptedException {
        String requestId = requestId(exchange);
        Headers headers = exchange.getRequestHeaders();
        boolean hasApp = headerPresent(headers, "X-App-Code") || headerPresent(headers, "X-App-Secret");
        boolean hasUser = headerPresent(headers, "X-User-Token");
        if (hasApp && hasUser) {
            writeError(exchange, 400, "CRED_AMBIGUOUS", requestId);
            return;
        }
        String code = firstHeader(headers, "X-App-Code");
        String secret = firstHeader(headers, "X-App-Secret");
        if (!hasApp || !appCode.equals(code) || !appSecret.equals(secret)) {
            writeError(exchange, 401, "IDENTITY_INVALID", requestId);
            return;
        }

        String path = exchange.getRequestURI().getPath();
        if (!GW_GET_PATHS.contains(path)) {
            writeError(exchange, 404, "NOT_FOUND", requestId);
            return;
        }
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            writeError(exchange, 405, "METHOD_NOT_ALLOWED", requestId);
            return;
        }
        if ("/gw/ping".equals(path)) {
            writeEnvelope(exchange, 200, "OK", "{\"ok\":true}", requestId);
            return;
        }
        proxy(exchange, "/open/hosts", true);
    }

    private void proxy(HttpExchange exchange, String upstreamPath, boolean gatewayInternal)
            throws IOException, InterruptedException {
        URI requestUri = exchange.getRequestURI();
        String query = requestUri.getRawQuery();
        String target = upstreamBase + upstreamPath + (query == null || query.isBlank() ? "" : "?" + query);

        byte[] body = isBodyless(exchange.getRequestMethod())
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
            if (HOP_BY_HOP.contains(lower) || GatewayInternalToken.HEADER.equalsIgnoreCase(name)) {
                continue;
            }
            if (gatewayInternal && (lower.equals("x-app-code")
                    || lower.equals("x-app-secret")
                    || lower.equals("x-user-token"))) {
                continue;
            }
            List<String> values = incoming.get(name);
            if (values == null) {
                continue;
            }
            for (String value : values) {
                try {
                    builder.header(name, value);
                } catch (IllegalArgumentException ignored) {
                    // Java HttpClient 拒收受限头（如 Expect）时跳过，避免整次转发变成 500
                }
            }
        }
        if (gatewayInternal) {
            builder.header(GatewayInternalToken.HEADER, internalToken);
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

    private static boolean isBodyless(String method) {
        return "GET".equalsIgnoreCase(method)
                || "HEAD".equalsIgnoreCase(method)
                || "DELETE".equalsIgnoreCase(method);
    }

    private static boolean headerPresent(Headers headers, String name) {
        List<String> values = headers.get(name);
        return values != null && !values.isEmpty() && values.getFirst() != null;
    }

    private static String firstHeader(Headers headers, String name) {
        List<String> values = headers.get(name);
        if (values == null || values.isEmpty()) {
            return null;
        }
        return values.getFirst();
    }

    private static String requestId(HttpExchange exchange) {
        String id = firstHeader(exchange.getRequestHeaders(), "X-Request-Id");
        if (id == null || id.isBlank()) {
            id = UUID.randomUUID().toString();
        }
        return id;
    }

    private static void writeError(HttpExchange exchange, int status, String code, String requestId)
            throws IOException {
        writeRaw(exchange, status, envelopeJson(code, code, "null", requestId, code));
    }

    private static void writeEnvelope(
            HttpExchange exchange, int status, String code, String dataJson, String requestId) throws IOException {
        writeRaw(exchange, status, envelopeJson(code, "成功", dataJson, requestId, null));
    }

    private static String envelopeJson(String code, String message, String dataJson, String requestId, String errorCode) {
        String errors = errorCode == null
                ? "[]"
                : "[{\"code\":\"" + errorCode + "\",\"field\":null,\"msg\":\"" + errorCode + "\"}]";
        String time = OffsetDateTime.now(ZoneOffset.ofHours(8)).format(TIME);
        return "{\"code\":\"" + code + "\",\"message\":\"" + message + "\",\"data\":" + dataJson
                + ",\"errors\":" + errors + ",\"request_id\":\"" + requestId + "\",\"server_time\":\"" + time + "\"}";
    }

    private static void writeRaw(HttpExchange exchange, int status, String json) throws IOException {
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
}
