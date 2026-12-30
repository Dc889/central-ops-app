package com.centralops.gateway;

import java.io.IOException;

/**
 * 独立进程启动简化网关（不连库）。
 *
 * <pre>
 * GATEWAY_PORT=8081 GATEWAY_UPSTREAM=http://127.0.0.1:18080 \
 *   VERIFY_GATEWAY_APP_CODE=mock-verifier VERIFY_GATEWAY_APP_SECRET=mock-gateway-secret \
 *   java -cp central-ops-1.0.0.jar com.centralops.gateway.GatewayApplication
 * </pre>
 */
public final class GatewayApplication {
    private GatewayApplication() {}

    public static void main(String[] args) throws IOException, InterruptedException {
        String bind = env("GATEWAY_BIND", "0.0.0.0");
        int port = Integer.parseInt(env("GATEWAY_PORT", "8081"));
        String upstream = env("GATEWAY_UPSTREAM", "http://127.0.0.1:18080");
        String appCode = firstNonBlank(
                System.getenv("VERIFY_GATEWAY_APP_CODE"),
                System.getenv("GATEWAY_APP_CODE"),
                "mock-verifier");
        String appSecret = firstNonBlank(
                System.getenv("VERIFY_GATEWAY_APP_SECRET"),
                System.getenv("GATEWAY_APP_SECRET"),
                "mock-gateway-secret");
        GatewayProxy proxy = new GatewayProxy(bind, port, upstream, appCode, appSecret);
        proxy.start();
        Runtime.getRuntime().addShutdownHook(new Thread(proxy::close));
        Thread.currentThread().join();
    }

    private static String env(String key, String fallback) {
        String value = System.getenv(key);
        return value == null || value.isBlank() ? fallback : value;
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return "";
    }
}
