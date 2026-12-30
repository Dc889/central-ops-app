package com.centralops.alert;

import com.centralops.common.DateTimes;
import com.centralops.common.JsonSupport;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 告警处理轨迹写入。编号用随机值，避免流水线与人工处置争用序列行锁。 */
@Component
public class AlertActionLog {
    private final JdbcTemplate jdbc;
    private final JsonSupport json;

    public AlertActionLog(JdbcTemplate jdbc, JsonSupport json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public void record(String alertId, String action, String operatorId, Map<String, Object> detail, int resetEpoch) {
        jdbc.update(
                """
                INSERT INTO ops.alert_action (action_id, alert_id, action, operator_id, detail, occurred_at, reset_epoch, created_by, updated_by)
                VALUES (?,?,?,?,?,?,?,?,?)
                """,
                "ACT" + UUID.randomUUID().toString().replace("-", "").substring(0, 20),
                alertId, action, operatorId, json.jsonb(detail == null ? Map.of() : detail),
                DateTimes.now(), resetEpoch, operatorId, operatorId);
    }
}
