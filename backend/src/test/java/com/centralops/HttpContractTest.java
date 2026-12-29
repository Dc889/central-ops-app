package com.centralops;

import com.centralops.common.*;
import com.centralops.sys.HealthController;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.web.bind.annotation.*;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.hamcrest.Matchers.aMapWithSize;

class HttpContractTest {
    @RestController
    static class FailureProbe {
        @GetMapping("/failure/{code}")
        void fail(@PathVariable("code") String code) {
            throw new ApiException(ErrorCode.valueOf(code));
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new HealthController(), new FailureProbe())
            .setControllerAdvice(new ApiAdvice()).build();

    @Test
    void health() throws Exception {
        mvc.perform(get("/api/v1/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$", aMapWithSize(6)))
                .andExpect(jsonPath("$.code").value("OK"))
                .andExpect(jsonPath("$.message").value("成功"))
                .andExpect(jsonPath("$.data.status").value("UP"))
                .andExpect(jsonPath("$.errors").isEmpty())
                .andExpect(jsonPath("$.request_id").isString())
                .andExpect(jsonPath("$.server_time").isString());
    }

    @Test
    void malformedEpochKeepsRequestIdInErrorResponse() throws Exception {
        String requestId = "10000000-0000-4000-8000-000000000001";
        mvc.perform(get("/api/v1/health").header("X-Request-Id", requestId)
                        .header("X-Reset-Epoch", "invalid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.request_id").value(requestId))
                .andExpect(jsonPath("$.code").value("BAD_REQUEST"))
                .andExpect(jsonPath("$.errors[0]", aMapWithSize(3)));
    }

    @ParameterizedTest
    @CsvSource({
        "BAD_REQUEST,400",
        "UNAUTHENTICATED,401",
        "LOGIN_FAILED,401",
        "FORBIDDEN,403",
        "NOT_FOUND,404",
        "VERSION_CONFLICT,409",
        "STATE_CONFLICT,409",
        "DUPLICATE_NAME,409",
        "IN_USE,409",
        "TOKEN_EXPIRED,410",
        "ACTIVATION_INVALID,410",
        "VALIDATION_FAILED,422",
        "RATE_LIMITED,429",
        "INTERNAL_ERROR,500",
        "SERVICE_UNAVAILABLE,503",
        "CRED_AMBIGUOUS,400",
        "IDENTITY_INVALID,401",
        "COCKPIT_DENIED,403",
        "APP_DISABLED,403",
        "METHOD_DENIED,403",
        "GRANT_NONE,403",
        "GRANT_SUSPENDED,403",
        "GRANT_NOT_YET_VALID,403",
        "SCOPE_DENIED,403",
        "GRANT_REVOKED,403",
        "GRANT_EXPIRED,403",
        "METHOD_NOT_ALLOWED,405",
        "DRILL_REFRESH_REQUIRED,409",
        "ENTRY_CHECK_INCOMPLETE,409",
        "SEAT_DECIDED,409",
        "QUARANTINE_LOCKED,409",
        "TXN_CLOSED,409",
        "STRUCT_IMMUTABLE,409",
        "QUOTA_HELD,409",
        "TARGET_INACTIVE,409",
        "NO_HANDLER,409",
        "APPROVER_REUSED,409",
        "MATERIAL_LOCKED,409",
        "IDEM_CONFLICT,409",
        "SUCCESSOR_INVALID,409",
        "REASSIGN_PENDING,409",
        "APP_OWNER_ROLE,409",
        "READONLY_VIOLATION,422",
        "K_INVALID,422",
        "COND_EMPTY,422",
        "METER_UNSUPPORTED,422",
        "QUOTA_BELOW_USED,422",
        "DISPATCH_UNKNOWN,422",
        "SLA_COND_INVALID,422",
        "MODE_NOT_ALLOWED,422",
        "SELF_DISABLE,422",
        "LAST_ADMIN,422",
        "ROLE_REQUIRED,422",
        "USAGE_MISMATCH,502",
        "EGRESS_MASK_FAILED,503",
        "METER_UNAVAILABLE,503",
        "DISPATCH_PENDING,503"
    })
    void reportsContractStatus(String code, int expected) throws Exception {
        mvc.perform(get("/failure/" + code)).andExpect(status().is(expected))
                .andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.errors[0].code").value(code));
    }
}
