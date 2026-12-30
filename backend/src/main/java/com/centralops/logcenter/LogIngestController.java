package com.centralops.logcenter;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class LogIngestController {
    private final LogIngestService service;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public LogIngestController(LogIngestService service, AccessGuard access, SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.service = service;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @PostMapping({"/api/v1/ingest/logs", "/api/v1/demo/inject/logs"})
    public ApiResponse<Map<String, Object>> ingest(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireLogIngest(user);
        return ApiResponse.success(service.ingest(body, user), request);
    }
}
