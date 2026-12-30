package com.centralops.gateway;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 网关 → 核心内部转发令牌。默认进程启动时用 SecureRandom 生成；可通过配置覆盖以便独立网关进程对齐。
 */
@Component
public class GatewayInternalToken {
    public static final String HEADER = "X-Centralops-Gateway";

    private final String value;

    public GatewayInternalToken(@Value("${centralops.gateway.internal-token:}") String configured) {
        if (configured != null && !configured.isBlank()) {
            this.value = configured.trim();
        } else {
            byte[] bytes = new byte[32];
            new SecureRandom().nextBytes(bytes);
            this.value = HexFormat.of().formatHex(bytes);
        }
    }

    public String value() {
        return value;
    }

    public boolean matches(String provided) {
        if (provided == null) {
            return false;
        }
        byte[] expected = value.getBytes(StandardCharsets.UTF_8);
        byte[] actual = provided.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }
}
