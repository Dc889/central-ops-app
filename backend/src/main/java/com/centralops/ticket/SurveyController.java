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
public class SurveyController {
    private final SurveyService surveys;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public SurveyController(
            SurveyService surveys,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.surveys = surveys;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @GetMapping("/api/v1/satisfaction/stats")
    public ApiResponse<Map<String, Object>> stats(
            @RequestParam String from, @RequestParam String to, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.stats(from, to), request);
    }

    @GetMapping("/api/v1/surveys/pending")
    public ApiResponse<Map<String, Object>> pendingSurveys(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        return ApiResponse.success(surveys.pendingForUser(user), request);
    }

    @PostMapping("/api/v1/surveys/{id}/submit")
    public ApiResponse<Map<String, Object>> submitSurvey(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        return ApiResponse.success(surveys.submitAnswer(id, body, user, request), request);
    }

    @GetMapping("/api/v1/surveys")
    public ApiResponse<Map<String, Object>> listSurveys(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.listSurveys(page, pageSize, keyword, sort), request);
    }

    @PostMapping("/api/v1/surveys")
    public ApiResponse<Map<String, Object>> createSurvey(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.createSurvey(body, user), request);
    }

    @GetMapping("/api/v1/surveys/{id}")
    public ApiResponse<Map<String, Object>> getSurvey(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.getSurvey(id), request);
    }

    @PutMapping("/api/v1/surveys/{id}")
    public ApiResponse<Map<String, Object>> updateSurvey(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.updateSurvey(id, body, user), request);
    }

    @DeleteMapping("/api/v1/surveys/{id}")
    public ApiResponse<Map<String, Object>> deleteSurvey(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.deleteSurvey(id, user), request);
    }

    @GetMapping("/api/v1/surveys/{id}/results")
    public ApiResponse<Map<String, Object>> results(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.results(id), request);
    }

    @PostMapping("/api/v1/surveys/{id}/enable")
    public ApiResponse<Map<String, Object>> enableSurvey(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.enableSurvey(id, body, user), request);
    }

    @PostMapping("/api/v1/surveys/{id}/disable")
    public ApiResponse<Map<String, Object>> disableSurvey(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.disableSurvey(id, body, user), request);
    }

    @GetMapping("/api/v1/survey-triggers")
    public ApiResponse<Map<String, Object>> listTriggers(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.listTriggers(page, pageSize, keyword, sort), request);
    }

    @PostMapping("/api/v1/survey-triggers")
    public ApiResponse<Map<String, Object>> createTrigger(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.createTrigger(body, user), request);
    }

    @GetMapping("/api/v1/survey-triggers/{id}")
    public ApiResponse<Map<String, Object>> getTrigger(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.getTrigger(id), request);
    }

    @PutMapping("/api/v1/survey-triggers/{id}")
    public ApiResponse<Map<String, Object>> updateTrigger(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.updateTrigger(id, body, user), request);
    }

    @DeleteMapping("/api/v1/survey-triggers/{id}")
    public ApiResponse<Map<String, Object>> deleteTrigger(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.deleteTrigger(id, user), request);
    }

    @PostMapping("/api/v1/survey-triggers/{id}/enable")
    public ApiResponse<Map<String, Object>> enableTrigger(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.enableTrigger(id, body, user), request);
    }

    @PostMapping("/api/v1/survey-triggers/{id}/disable")
    public ApiResponse<Map<String, Object>> disableTrigger(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.disableTrigger(id, body, user), request);
    }

    @GetMapping("/api/v1/survey-respondents")
    public ApiResponse<Map<String, Object>> listRespondents(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.listRespondents(page, pageSize, keyword, sort), request);
    }

    @PostMapping("/api/v1/survey-respondents")
    public ApiResponse<Map<String, Object>> createRespondent(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.createRespondent(body, user), request);
    }

    @GetMapping("/api/v1/survey-respondents/{id}")
    public ApiResponse<Map<String, Object>> getRespondent(@PathVariable String id, HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.getRespondent(id), request);
    }

    @PutMapping("/api/v1/survey-respondents/{id}")
    public ApiResponse<Map<String, Object>> updateRespondent(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.updateRespondent(id, body, user), request);
    }

    @DeleteMapping("/api/v1/survey-respondents/{id}")
    public ApiResponse<Map<String, Object>> deleteRespondent(@PathVariable String id, HttpServletRequest request) {
        UserPrincipal user = writeAdmin(request);
        return ApiResponse.success(surveys.deleteRespondent(id, user), request);
    }

    @GetMapping("/api/v1/survey-followups")
    public ApiResponse<Map<String, Object>> listFollowups(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String sort,
            HttpServletRequest request) {
        read(request);
        return ApiResponse.success(surveys.listFollowups(page, pageSize, keyword, status, sort), request);
    }

    @PostMapping("/api/v1/survey-followups/{id}/finish")
    public ApiResponse<Map<String, Object>> finishFollowup(
            @PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        UserPrincipal user = writeFollowup(request);
        return ApiResponse.success(surveys.finishFollowup(id, body, user), request);
    }

    private UserPrincipal read(HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireSurveysRead(user);
        return user;
    }

    private UserPrincipal writeAdmin(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireSurveysWrite(user);
        return user;
    }

    private UserPrincipal writeFollowup(HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireFollowupWrite(user);
        return user;
    }
}
