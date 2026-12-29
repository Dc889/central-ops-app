package com.centralops.common;

import java.time.OffsetDateTime;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record AuditFields(String createdBy, OffsetDateTime createdAt, String updatedBy,
                          OffsetDateTime updatedAt, int rowVersion, boolean deleted, int resetEpoch) {}
