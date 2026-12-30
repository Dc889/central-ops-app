package com.centralops.common;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;

/** API 时间统一按东八区 +08:00 输出，与 server_time 一致。 */
public final class DateTimes {
    public static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final DateTimeFormatter API =
            DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSSXXX");

    private DateTimes() {}

    public static OffsetDateTime now() {
        return OffsetDateTime.now(TZ);
    }

    public static OffsetDateTime toApi(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof OffsetDateTime odt) {
            return odt.withOffsetSameInstant(TZ);
        }
        if (value instanceof Timestamp ts) {
            return ts.toInstant().atOffset(TZ);
        }
        if (value instanceof LocalDateTime ldt) {
            return ldt.atOffset(TZ);
        }
        if (value instanceof java.time.Instant instant) {
            return instant.atOffset(TZ);
        }
        throw new IllegalArgumentException("Unsupported datetime type: " + value.getClass().getName());
    }

    public static String formatApi(Object value) {
        OffsetDateTime odt = toApi(value);
        return odt == null ? null : odt.format(API);
    }
}
