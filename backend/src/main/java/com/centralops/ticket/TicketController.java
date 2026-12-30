package com.centralops.ticket;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class TicketController {
    private final TicketService tickets;
    private final SessionService sessions;
    private final boolean demo;

    public TicketController(
            TicketService tickets, SessionService sessions, @Value("${centralops.env:demo}") String env) {
        this.tickets = tickets;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/tickets")
    public ApiResponse<Map<String, Object>> list(
            @RequestParam(required = false) String view,
            @RequestParam(required = false) String keyword,
            @RequestParam(name = "ticket_type", required = false) String ticketType,
            @RequestParam(required = false) String status,
            @RequestParam(name = "biz_id", required = false) String bizId,
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(
                tickets.list(user, view, keyword, ticketType, status, bizId, page, pageSize, sort), request);
    }

    @PostMapping("/api/v1/tickets/precheck")
    public ApiResponse<Map<String, Object>> precheck(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        write(request);
        return ApiResponse.success(tickets.precheck(body), request);
    }

    @PostMapping("/api/v1/tickets")
    public ApiResponse<Map<String, Object>> create(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.create(body, user), request);
    }

    @GetMapping("/api/v1/tickets/{no}")
    public ApiResponse<Map<String, Object>> get(@PathVariable String no, HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(tickets.get(no, user), request);
    }

    @GetMapping("/api/v1/tickets/{no}/transfer-candidates")
    public ApiResponse<List<Map<String, Object>>> transferCandidates(
            @PathVariable String no, HttpServletRequest request) {
        UserPrincipal user = read(request);
        return ApiResponse.success(tickets.transferCandidates(no, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/accept")
    public ApiResponse<Map<String, Object>> accept(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.accept(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/approve")
    public ApiResponse<Map<String, Object>> approve(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.approve(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/return")
    public ApiResponse<Map<String, Object>> returnTicket(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.returnTicket(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/resubmit")
    public ApiResponse<Map<String, Object>> resubmit(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.resubmit(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/suspend")
    public ApiResponse<Map<String, Object>> suspend(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.suspend(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/resume")
    public ApiResponse<Map<String, Object>> resume(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.resume(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/transfer")
    public ApiResponse<Map<String, Object>> transfer(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.transfer(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/withdraw")
    public ApiResponse<Map<String, Object>> withdraw(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.withdraw(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/abandon")
    public ApiResponse<Map<String, Object>> abandon(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.abandon(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/terminate")
    public ApiResponse<Map<String, Object>> terminate(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.terminate(no, body, user), request);
    }

    @PostMapping("/api/v1/tickets/{no}/close")
    public ApiResponse<Map<String, Object>> close(
            @PathVariable String no, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = write(request);
        return ApiResponse.success(tickets.close(no, body, user), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request);
        return AuthSupport.requireUser(request);
    }

    private UserPrincipal write(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        return AuthSupport.requireUser(request);
    }
}
