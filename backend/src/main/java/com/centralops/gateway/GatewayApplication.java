package com.centralops.gateway;

import java.io.IOException;

/**
 * 独立进程启动简化网关（不连库）。
 *
 * <pre>
 * java -cp central-ops-1.0.0.jar com.centralops.gateway.GatewayApplication
 * # 或
 * GATEWAY_PORT=8081 GATEWAY_UPSTREAM=http://127.0.0.1:18080 \\
 *   java -cp central-ops-1.0.0.jar com.centralops.gateway.GatewayApplication
 * </pre>
 */
public final class GatewayApplication {
    private GatewayApplication() {}

    public static void main(String[] args) throws IOException, InterruptedException {
        String bind = env("GATEWAY_BIND", "0.0.0.0");
        int port = Integer.parseInt(env("GATEWAY_PORT", "8081"));
        String upstream = env("GATEWAY_UPSTREAM", "http://127.0.0.1:18080");
        GatewayProxy proxy = new GatewayProxy(bind, port, upstream);
        proxy.start();
        Runtime.getRuntime().addShutdownHook(new Thread(proxy::close));
        Thread.currentThread().join();
    }

    private static String env(String key, String fallback) {
        String value = System.getenv(key);
        return value == null || value.isBlank() ? fallback : value;
    }
}
