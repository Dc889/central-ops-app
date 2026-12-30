package com.centralops.gateway;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * API-M10-012：对外查询主机信息。仅接受简化网关内部转发。
 */
@RestController
public class OpenHostsController {
    private final JdbcTemplate jdbc;
    private final GatewayInternalToken internalToken;

    public OpenHostsController(JdbcTemplate jdbc, GatewayInternalToken internalToken) {
        this.jdbc = jdbc;
        this.internalToken = internalToken;
    }

    @GetMapping("/open/hosts")
    public ApiResponse<Map<String, Object>> hosts(
            @RequestParam(value = "ci_id", required = false) String ciId,
            @RequestParam(value = "biz_id", required = false) String bizId,
            HttpServletRequest request) {
        RequestContext.read(request);
        if (!internalToken.matches(request.getHeader(GatewayInternalToken.HEADER))) {
            throw new ApiException(ErrorCode.FORBIDDEN);
        }

        StringBuilder sql = new StringBuilder(
                """
                SELECT h.ci_id, ci.ci_name AS hostname, h.device_model, m.cluster_id, c.biz_id, h.run_status
                FROM ops.cmdb_host h
                JOIN ops.cmdb_ci ci ON ci.ci_id = h.ci_id AND ci.deleted = false AND ci.ci_type = 'HOST'
                JOIN ops.cmdb_module m ON m.module_id = h.module_id AND m.deleted = false
                JOIN ops.cmdb_cluster c ON c.cluster_id = m.cluster_id AND c.deleted = false
                WHERE h.deleted = false
                """);
        List<Object> args = new ArrayList<>();
        if (ciId != null && !ciId.isBlank()) {
            sql.append(" AND h.ci_id = ?");
            args.add(ciId.trim());
        }
        if (bizId != null && !bizId.isBlank()) {
            sql.append(" AND c.biz_id = ?");
            args.add(bizId.trim());
        }
        sql.append(" ORDER BY h.ci_id");

        List<Map<String, Object>> rows = jdbc.queryForList(sql.toString(), args.toArray());
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("ci_id", row.get("ci_id"));
            item.put("hostname", row.get("hostname"));
            item.put("device_model", row.get("device_model"));
            item.put("biz_id", row.get("biz_id"));
            item.put("run_status", row.get("run_status"));
            items.add(item);
        }
        return ApiResponse.success(Map.of("items", items), request);
    }
}
