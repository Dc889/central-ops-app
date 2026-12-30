package com.centralops.common;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class PageSupport {
    public static final Set<Integer> PAGE_SIZES = Set.of(20, 50, 100);

    private PageSupport() {}

    public static int page(Integer page) {
        int value = page == null ? 1 : page;
        if (value < 1) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return value;
    }

    public static int pageSize(Integer pageSize) {
        int value = pageSize == null ? 20 : pageSize;
        if (!PAGE_SIZES.contains(value)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return value;
    }

    public static SortSpec parseSort(String sort, Set<String> allowed, String defaultField, String defaultDir) {
        String field = defaultField;
        String dir = defaultDir;
        if (sort != null && !sort.isBlank()) {
            String[] parts = sort.split(":", 2);
            if (parts.length != 2 || !allowed.contains(parts[0]) || !("asc".equals(parts[1]) || "desc".equals(parts[1]))) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED);
            }
            field = parts[0];
            dir = parts[1];
        }
        return new SortSpec(field, dir);
    }

    public static Map<String, Object> pageData(List<?> items, int total, int page, int pageSize) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("total", total);
        data.put("page", page);
        data.put("page_size", pageSize);
        return data;
    }

    public record SortSpec(String field, String dir) {}
}
