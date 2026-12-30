package com.centralops.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class DateTimesTest {
    @Test
    void formatsUtcTimestampAsPlus0800() {
        Timestamp utc = Timestamp.from(Instant.parse("2026-12-30T01:21:39.049Z"));
        String formatted = DateTimes.formatApi(utc);
        assertEquals("2026-12-30T09:21:39.049+08:00", formatted);
        assertTrue(formatted.endsWith("+08:00"));
    }

    @Test
    void convertsOffsetDateTimeToShanghai() {
        OffsetDateTime utc = OffsetDateTime.of(2026, 12, 30, 1, 0, 0, 0, ZoneOffset.UTC);
        OffsetDateTime api = DateTimes.toApi(utc);
        assertEquals(ZoneOffset.ofHours(8), api.getOffset());
        assertEquals(9, api.getHour());
    }

    @Test
    void nullSafe() {
        assertNull(DateTimes.formatApi(null));
        assertNull(DateTimes.toApi(null));
    }
}
