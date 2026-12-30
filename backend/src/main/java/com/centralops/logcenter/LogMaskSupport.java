package com.centralops.logcenter;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.regex.Pattern;

public final class LogMaskSupport {
    public static final Pattern MOBILE_RE = Pattern.compile("1[3-9]\\d{9}");

    private LogMaskSupport() {}

    public static String maskMobile(Object value) {
        String s = value == null ? "" : String.valueOf(value);
        if (s.isEmpty()) {
            return s;
        }
        if (s.length() < 7) {
            return "******";
        }
        return s.substring(0, 3) + "*".repeat(s.length() - 7) + s.substring(s.length() - 4);
    }

    public static String maskAccount(Object value) {
        String s = value == null ? "" : String.valueOf(value);
        if (s.isEmpty()) {
            return s;
        }
        if (s.length() <= 4) {
            return "******";
        }
        return s.substring(0, 2) + "*".repeat(s.length() - 4) + s.substring(s.length() - 2);
    }

    public static Object applyAlgo(Object value, Map<String, Object> rule) {
        String s = value == null ? "" : String.valueOf(value);
        @SuppressWarnings("unchecked")
        Map<String, Object> p = rule.get("algo_params") instanceof Map<?, ?> m
                ? (Map<String, Object>) m
                : Map.of();
        String algorithm = String.valueOf(rule.getOrDefault("algorithm", "MASK"));
        return switch (algorithm) {
            case "REPLACE" -> String.valueOf(p.getOrDefault("value", p.getOrDefault("fixed", "X")));
            case "HASH" -> sha16("demo:" + s);
            case "TRUNCATE" -> {
                int keep = num(p.getOrDefault("keep", p.getOrDefault("n", 3)), 3);
                yield s.substring(0, Math.min(keep, s.length()));
            }
            case "NULLIFY" -> null;
            default -> {
                int pre = num(p.getOrDefault("keep_prefix", p.getOrDefault("prefix", 3)), 3);
                int suf = num(p.getOrDefault("keep_suffix", p.getOrDefault("suffix", 4)), 4);
                if (s.length() <= pre + suf) {
                    yield "******";
                }
                yield s.substring(0, pre)
                        + "*".repeat(s.length() - pre - suf)
                        + (suf > 0 ? s.substring(s.length() - suf) : "");
            }
        };
    }

    public static String scrubSecrets(String text) {
        String s = text == null ? "" : text;
        s = s.replaceAll("(?i)(password|passwd|pwd|token|secret)\\s*[=:]\\s*\\S+", "$1=******");
        return MOBILE_RE.matcher(s).replaceAll(m -> maskMobile(m.group()));
    }

    private static int num(Object v, int def) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (Exception ex) {
            return def;
        }
    }

    private static String sha16(String s) {
        try {
            byte[] dig = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(dig).substring(0, 16);
        } catch (Exception ex) {
            throw new IllegalStateException(ex);
        }
    }
}
