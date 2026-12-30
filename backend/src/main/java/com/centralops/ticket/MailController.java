package com.centralops.ticket;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MailController {
    private final MailService mails;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public MailController(
            MailService mails, AccessGuard access, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.mails = mails;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/mail-inbox")
    public ApiResponse<Map<String, Object>> inbox(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(name = "channel_id", required = false) String channelId,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(mails.inbox(page, pageSize, channelId, sort), request);
    }

    @GetMapping("/api/v1/mail-channels")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(mails.list(page, pageSize, keyword, sort), request);
    }

    @GetMapping("/api/v1/mail-channels/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(mails.get(id), request);
    }

    @PostMapping("/api/v1/mail-channels/test")
    public ApiResponse<Map<String, Object>> test(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request);
        return ApiResponse.success(mails.test(body), request);
    }

    @PostMapping("/api/v1/mail-channels")
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(mails.create(body, user), request);
    }

    @PutMapping("/api/v1/mail-channels/{id}")
    public ApiResponse<Map<String, Object>> update(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(mails.update(id, body, user), request);
    }

    @DeleteMapping("/api/v1/mail-channels/{id}")
    public ApiResponse<Map<String, Object>> delete(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(mails.delete(id, user), request);
    }

    @PostMapping("/api/v1/mail-channels/{id}/enable")
    public ApiResponse<Map<String, Object>> enable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(mails.enable(id, body, user), request);
    }

    @PostMapping("/api/v1/mail-channels/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(mails.disable(id, body, user), request);
    }

    private void read(HttpServletRequest request) {
        RequestContext.read(request);
        access.requireMailRead(AuthSupport.requireUser(request));
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireMailWrite(user);
        return user;
    }
}
