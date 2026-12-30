package com.centralops.ticket;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ServicePersonController {
    @GetMapping("/api/v1/service/persons")
    public ApiResponse<List<Map<String, Object>>> persons(HttpServletRequest request) {
        RequestContext.read(request);
        AuthSupport.requireUser(request);
        return ApiResponse.success(P3Values.PERSONS, request);
    }
}
