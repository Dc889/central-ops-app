package com.centralops.p5;

import com.centralops.common.ApiException;
import com.centralops.common.AuditService;
import com.centralops.common.ErrorCode;
import com.centralops.common.JsonSupport;
import com.centralops.common.UserPrincipal;
import com.fasterxml.jackson.core.type.TypeReference;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/** 将已鉴权的 P5 请求转发到内嵌运行时，并补齐越权审计。 */
@Service
public class P5ProxyService {
    /** hop-by-hop 与 Java HttpClient 受限请求头，转发时必须剔除，避免 Expect: 100-continue 等触发 500。 */
    private static final Set<String> HOP = Set.of(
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

    private final P5Sidecar sidecar;
    private final AuditService audits;
    private final JsonSupport json;
    private final HttpClient client = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    public P5ProxyService(P5Sidecar sidecar, AuditService audits, JsonSupport json) {
        this.sidecar = sidecar;
        this.audits = audits;
        this.json = json;
    }

    public void proxyApi(UserPrincipal user, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        if (!sidecar.ready()) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE, "P5 运行时未就绪");
        }
        String target = sidecar.baseUrl()
                + request.getRequestURI()
                + (request.getQueryString() == null ? "" : "?" + request.getQueryString());
        byte[] body = readBody(request);
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(target))
                .timeout(Duration.ofSeconds(60))
                .method(
                        request.getMethod(),
                        body.length == 0
                                ? HttpRequest.BodyPublishers.noBody()
                                : HttpRequest.BodyPublishers.ofByteArray(body));
        copyHeaders(request, builder, false);
        Map<String, Object> userCtx = new LinkedHashMap<>();
        userCtx.put("user_id", user.userId());
        userCtx.put("person_id", user.personId());
        userCtx.put("name", user.name());
        userCtx.put("roles", user.roles());
        userCtx.put("status", "ACTIVE");
        String encoded = Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString(json.write(userCtx).getBytes(StandardCharsets.UTF_8));
        builder.header("X-P5-User", encoded);
        builder.header("X-P5-Internal-Token", sidecar.token());
        HttpResponse<byte[]> upstream = send(builder);
        writeUpstream(user, request, response, upstream);
    }

    public void proxyGateway(HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (!sidecar.ready()) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE, "P5 运行时未就绪");
        }
        String target = sidecar.baseUrl()
                + request.getRequestURI()
                + (request.getQueryString() == null ? "" : "?" + request.getQueryString());
        byte[] body = readBody(request);
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(target))
                .timeout(Duration.ofSeconds(60))
                .method(
                        request.getMethod(),
                        body.length == 0
                                ? HttpRequest.BodyPublishers.noBody()
                                : HttpRequest.BodyPublishers.ofByteArray(body));
        copyHeaders(request, builder, true);
        builder.header("X-P5-Internal-Token", sidecar.token());
        HttpResponse<byte[]> upstream = send(builder);
        writeRaw(response, upstream);
    }

    private HttpResponse<byte[]> send(HttpRequest.Builder builder) {
        try {
            return client.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE);
        } catch (IOException ex) {
            throw new ApiException(ErrorCode.SERVICE_UNAVAILABLE, "P5 运行时不可用");
        }
    }

    private void writeUpstream(
            UserPrincipal user, HttpServletRequest request, HttpServletResponse response, HttpResponse<byte[]> upstream)
            throws IOException {
        if (upstream.statusCode() == 403) {
            audits.denied(user, "ACCESS", request.getRequestURI(), "FORBIDDEN", Map.of(
                    "path", request.getRequestURI(),
                    "method", request.getMethod()), request);
        }
        writeRaw(response, upstream);
    }

    private void writeRaw(HttpServletResponse response, HttpResponse<byte[]> upstream) throws IOException {
        response.setStatus(upstream.statusCode());
        upstream.headers().map().forEach((name, values) -> {
            if (name == null) {
                return;
            }
            String lower = name.toLowerCase(Locale.ROOT);
            if (HOP.contains(lower)) {
                return;
            }
            for (String value : values) {
                response.addHeader(name, value);
            }
        });
        byte[] body = upstream.body() == null ? new byte[0] : upstream.body();
        if (body.length > 0
                && response.getContentType() == null
                && upstream.headers().firstValue("content-type").isEmpty()) {
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        }
        response.getOutputStream().write(body);
    }

    public static boolean shouldForwardHeader(String name) {
        if (name == null || name.isBlank()) {
            return false;
        }
        String lower = name.toLowerCase(Locale.ROOT);
        return !HOP.contains(lower)
                && !lower.equals("x-p5-internal-token")
                && !lower.equals("x-p5-user");
    }

    private static void copyHeaders(HttpServletRequest request, HttpRequest.Builder builder, boolean gateway) {
        Enumeration<String> names = request.getHeaderNames();
        while (names.hasMoreElements()) {
            String name = names.nextElement();
            if (!shouldForwardHeader(name)) {
                continue;
            }
            Enumeration<String> values = request.getHeaders(name);
            while (values.hasMoreElements()) {
                try {
                    builder.header(name, values.nextElement());
                } catch (IllegalArgumentException ignored) {
                    // Java HttpClient 拒收受限头时跳过，避免整次转发变成 500
                }
            }
        }
    }

    private static byte[] readBody(HttpServletRequest request) throws IOException {
        try (InputStream in = request.getInputStream()) {
            return in.readAllBytes();
        }
    }

    public Map<String, Object> parseJsonBody(byte[] body) {
        if (body == null || body.length == 0) {
            return Map.of();
        }
        return json.read(new String(body, StandardCharsets.UTF_8), new TypeReference<>() {});
    }

    public List<Map<String, Object>> parseJsonList(byte[] body) {
        return json.read(new String(body, StandardCharsets.UTF_8), new TypeReference<>() {});
    }
}
