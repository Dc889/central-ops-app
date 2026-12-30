package com.centralops.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

class ApiExceptionMessageTest {
    @RestController
    static class Probe {
        @GetMapping("/probe/avoid")
        void avoid() {
            throw new ApiException(ErrorCode.FORBIDDEN, "不能审批与自己相关的工单");
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new Probe())
            .setControllerAdvice(new ApiAdvice())
            .build();

    @Test
    void customMessageSurfacesInEnvelope() throws Exception {
        mvc.perform(get("/probe/avoid"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"))
                .andExpect(jsonPath("$.message").value("不能审批与自己相关的工单"))
                .andExpect(jsonPath("$.errors[0].msg").value("不能审批与自己相关的工单"));
    }

    @Test
    void defaultConstructorKeepsCodeName() {
        ApiException ex = new ApiException(ErrorCode.NOT_FOUND);
        assertEquals(ErrorCode.NOT_FOUND, ex.code());
        assertEquals("NOT_FOUND", ex.detailMsg());
        assertTrue(ex.getMessage().contains("NOT_FOUND"));
    }
}
