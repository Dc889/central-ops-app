package com.centralops.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AuditService {
    public static final String ATTR_RECORDED = AuditService.class.getName() + ".recorded";

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AuditService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    public void record(
            UserPrincipal operator,
            String objectType,
            String objectId,
            String action,
            String result,
            Map<String, Object> detail,
            HttpServletRequest request) {
        String requestId = RequestContext.requestId(request);
        String clientIp = request.getRemoteAddr();
        int epoch = operator == null ? 0 : operator.resetEpoch();
        String operatorId = operator == null ? "SYSTEM" : operator.userId();
        String operatorRole = operator == null || operator.roles().isEmpty()
                ? null
                : String.join(",", operator.roles());
        String detailJson = toJson(detail);
        jdbc.update(
                """
                INSERT INTO audit.sys_audit (
                    audit_id, operator_id, operator_role, object_type, object_id, action,
                    occurred_at, result, client_ip, request_id, reset_epoch, detail,
                    created_by, updated_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)
                """,
                "AUD-" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                operatorId,
                operatorRole,
                objectType,
                objectId,
                action,
                DateTimes.now(),
                result,
                clientIp,
                requestId,
                epoch,
                detailJson,
                operatorId,
                operatorId);
        if (request != null) {
            request.setAttribute(ATTR_RECORDED, Boolean.TRUE);
        }
    }

    public void success(
            UserPrincipal operator,
            String objectType,
            String objectId,
            String action,
            Map<String, Object> detail,
            HttpServletRequest request) {
        record(operator, objectType, objectId, action, "SUCCESS", detail, request);
    }

    public boolean alreadyRecorded(HttpServletRequest request) {
        return request != null && Boolean.TRUE.equals(request.getAttribute(ATTR_RECORDED));
    }

    public void denied(
            UserPrincipal operator,
            String objectType,
            String objectId,
            String action,
            Map<String, Object> detail,
            HttpServletRequest request) {
        record(operator, objectType, objectId, action, "DENIED", detail, request);
    }

    private String toJson(Map<String, Object> detail) {
        if (detail == null || detail.isEmpty()) {
            return "{}";
        }
        try {
            return mapper.writeValueAsString(detail);
        } catch (JsonProcessingException ex) {
            return "{}";
        }
    }
}
