package com.centralops.workbench;

import com.centralops.common.JsonSupport;
import com.fasterxml.jackson.core.type.TypeReference;
import jakarta.annotation.PostConstruct;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

/**
 * 工作台页内表格演示数据，对齐 mock/data/tables.mjs 与前端 WorkbenchTable。
 */
@Service
public class WorkbenchTablesService {
    private static final ZoneOffset TZ = ZoneOffset.ofHours(8);
    private static final String TICKETS_KEY = "/service/entry:tickets";

    private final JsonSupport json;
    private Map<String, Map<String, Object>> tables = Map.of();

    public WorkbenchTablesService(JsonSupport json) {
        this.json = json;
    }

    @PostConstruct
    void load() throws Exception {
        ClassPathResource resource = new ClassPathResource("workbench/tables.json");
        try (InputStream in = resource.getInputStream()) {
            String raw = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            tables = json.read(raw, new TypeReference<>() {});
        }
    }

    public Map<String, Object> getTable(String page, String tab) {
        if (page == null || page.isBlank()) {
            return null;
        }
        String key = page + ":" + (tab == null ? "" : tab);
        Map<String, Object> table = tables.get(key);
        if (table == null) {
            return null;
        }
        Map<String, Object> copy = deepCopy(table);
        if (TICKETS_KEY.equals(key)) {
            rewriteTicketDates(copy);
        }
        return copy;
    }

    @SuppressWarnings("unchecked")
    private void rewriteTicketDates(Map<String, Object> table) {
        String today = LocalDate.now(TZ).toString();
        List<Map<String, Object>> rows = (List<Map<String, Object>>) table.get("rows");
        Map<String, Map<String, Object>> details = (Map<String, Map<String, Object>>) table.get("details");
        if (rows != null) {
            for (Map<String, Object> row : rows) {
                row.put("提交时间", onCurrentDay(String.valueOf(row.get("提交时间")), today));
                row.put("更新时间", onCurrentDay(String.valueOf(row.get("更新时间")), today));
                if (details != null) {
                    Map<String, Object> detail = details.get(String.valueOf(row.get("id")));
                    if (detail != null) {
                        List<Map<String, Object>> detailRows = (List<Map<String, Object>>) detail.get("rows");
                        if (detailRows != null) {
                            for (Map<String, Object> dr : detailRows) {
                                dr.put("时间", onCurrentDay(String.valueOf(dr.get("时间")), today));
                            }
                        }
                    }
                }
            }
        }
    }

    private static String onCurrentDay(String value, String today) {
        if (value == null || value.length() < 11) {
            return value;
        }
        return today + value.substring(10);
    }

    private Map<String, Object> deepCopy(Map<String, Object> source) {
        return json.read(json.write(source), new TypeReference<>() {});
    }
}
