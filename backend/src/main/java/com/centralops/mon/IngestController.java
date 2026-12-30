package com.centralops.mon;

import com.centralops.common.ApiResponse;
import com.centralops.common.RequestContext;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class IngestController {
    private final IngestService ingest;
    private final SessionService sessions;
    private final boolean demo;

    public IngestController(IngestService ingest, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.ingest = ingest;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/ingest/dispatches")
    public ApiResponse<Map<String, Object>> dispatches(
            @RequestParam(name = "ci_id", required = false) String ciId,
            HttpServletRequest request,
            HttpServletResponse response) {
        ingest.authenticate(request.getHeader("Authorization"));
        RequestContext.read(request);
        int epoch = sessions.currentResetEpoch();
        response.setHeader("X-Reset-Epoch", String.valueOf(epoch));
        return ApiResponse.success(Map.of("items", ingest.dispatches(ciId), "reset_epoch", epoch), request);
    }

    @PostMapping("/api/v1/ingest/dispatch-acks")
    public ApiResponse<Map<String, Object>> ack(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        ingest.authenticate(request.getHeader("Authorization"));
        int epoch = sessions.currentResetEpoch();
        RequestContext.forWrite(request, demo, epoch);
        return ApiResponse.success(ingest.ack(body, epoch), request);
    }

    @PostMapping("/api/v1/ingest/metrics")
    public ApiResponse<Map<String, Object>> metrics(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        ingest.authenticate(request.getHeader("Authorization"));
        int epoch = sessions.currentResetEpoch();
        RequestContext.forWrite(request, demo, epoch);
        return ApiResponse.success(ingest.metrics(body, epoch), request);
    }
}
