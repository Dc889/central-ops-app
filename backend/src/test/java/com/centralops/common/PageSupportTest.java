package com.centralops.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

class PageSupportTest {
    @Test
    void defaultsAndRejectsInvalidPageSize() {
        assertEquals(1, PageSupport.page(null));
        assertEquals(20, PageSupport.pageSize(null));
        assertThrows(ApiException.class, () -> PageSupport.page(0));
        assertThrows(ApiException.class, () -> PageSupport.pageSize(30));
    }

    @Test
    void parsesWhitelistSort() {
        PageSupport.SortSpec spec =
                PageSupport.parseSort("ci_name:asc", Set.of("ci_id", "ci_name", "updated_at"), "updated_at", "desc");
        assertEquals("ci_name", spec.field());
        assertEquals("asc", spec.dir());
        assertThrows(
                ApiException.class,
                () -> PageSupport.parseSort("hack:asc", Set.of("ci_id"), "updated_at", "desc"));
    }

    @Test
    void buildsPageEnvelope() {
        Map<String, Object> page = PageSupport.pageData(List.of("a"), 1, 1, 20);
        assertEquals(1, page.get("total"));
        assertEquals(20, page.get("page_size"));
        assertEquals(List.of("a"), page.get("items"));
    }
}
