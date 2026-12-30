package com.centralops.gateway;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * 在核心后端进程内拉起 :8081 简化网关（可用 centralops.gateway.enabled 关闭）。
 */
@Component
@Order(100)
@ConditionalOnProperty(prefix = "centralops.gateway", name = "enabled", havingValue = "true", matchIfMissing = true)
public class GatewayBootstrap implements ApplicationRunner {
    private static final Logger LOG = LoggerFactory.getLogger(GatewayBootstrap.class);

    private final String bindHost;
    private final int port;
    private final String upstream;
    private final String appCode;
    private final String appSecret;
    private final GatewayInternalToken internalToken;
    private GatewayProxy proxy;

    public GatewayBootstrap(
            @Value("${centralops.gateway.bind-host:0.0.0.0}") String bindHost,
            @Value("${centralops.gateway.port:8081}") int port,
            @Value("${centralops.gateway.upstream:http://127.0.0.1:18080}") String upstream,
            @Value("${centralops.gateway.app-code:mock-verifier}") String appCode,
            @Value("${centralops.gateway.app-secret:mock-gateway-secret}") String appSecret,
            GatewayInternalToken internalToken) {
        this.bindHost = bindHost;
        this.port = port;
        this.upstream = upstream;
        this.appCode = appCode;
        this.appSecret = appSecret;
        this.internalToken = internalToken;
    }

    @Override
    public void run(ApplicationArguments args) throws IOException {
        proxy = new GatewayProxy(bindHost, port, upstream, appCode, appSecret, internalToken.value());
        proxy.start();
    }

    @PreDestroy
    public void stop() {
        if (proxy != null) {
            proxy.close();
            LOG.info("Simplified gateway on :{} stopped", port);
        }
    }
}
