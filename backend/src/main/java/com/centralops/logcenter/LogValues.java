package com.centralops.logcenter;

import java.util.Set;

public final class LogValues {
    public static final Set<String> LOG_TYPES =
            Set.of("BASTION", "APP_ACCESS", "DEVICE", "EVENT", "NGINX", "TOMCAT", "MYSQL", "KAFKA");
    public static final Set<String> PARSERS = Set.of("JSON", "DELIMITER", "REGEX");
    public static final Set<String> ALGORITHMS = Set.of("MASK", "REPLACE", "HASH", "TRUNCATE", "NULLIFY");
    public static final Set<String> LEVELS = Set.of("CRITICAL", "MAJOR", "MINOR", "INFO");

    private LogValues() {}
}
