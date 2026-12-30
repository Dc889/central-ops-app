package com.centralops.cmdb;

import com.centralops.common.ApiException;
import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.ErrorCode;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CmdbController {
    private final CmdbService cmdb;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public CmdbController(
            CmdbService cmdb,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.cmdb = cmdb;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    public record NetdevOwnerBody(Integer row_version, String owner_user_id) {}

    @GetMapping("/api/v1/cmdb/biz")
    public ApiResponse<Map<String, Object>> listBiz(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            @RequestParam(name = "biz_level", required = false) String bizLevel,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(cmdb.listBiz(page, pageSize, keyword, sort, bizLevel), request);
    }

    @GetMapping("/api/v1/cmdb/tree")
    public ApiResponse<Map<String, Object>> tree(
            @RequestParam(name = "biz_id", required = false) String bizId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(cmdb.getTree(bizId), request);
    }

    @PatchMapping("/api/v1/cmdb/biz/{bizId}")
    public ApiResponse<Map<String, Object>> updateBiz(
            @PathVariable String bizId, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.updateBiz(bizId, body, user, request), request);
    }

    @GetMapping("/api/v1/cmdb/cis")
    public ApiResponse<Map<String, Object>> listCis(
            @RequestParam(required = false) Integer page,
            @RequestParam(name = "page_size", required = false) Integer pageSize,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String sort,
            @RequestParam(name = "ci_type", required = false) String ciType,
            @RequestParam(name = "biz_id", required = false) String bizId,
            @RequestParam(name = "device_model", required = false) String deviceModel,
            @RequestParam(name = "run_status", required = false) String runStatus,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(
                cmdb.listCis(page, pageSize, keyword, sort, ciType, bizId, deviceModel, runStatus), request);
    }

    @GetMapping("/api/v1/cmdb/cis/{ciId}")
    public ApiResponse<Map<String, Object>> getCi(@PathVariable String ciId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(cmdb.getCi(ciId), request);
    }

    @GetMapping("/api/v1/cmdb/cis/{ciId}/relations")
    public ApiResponse<Map<String, Object>> relations(
            @PathVariable String ciId,
            @RequestParam(required = false) Integer depth,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(cmdb.getRelations(ciId, depth), request);
    }

    @PostMapping("/api/v1/cmdb/cis")
    public ApiResponse<Map<String, Object>> createCi(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.createCi(body, user, request), request);
    }

    @PatchMapping("/api/v1/cmdb/cis/{ciId}")
    public ApiResponse<Map<String, Object>> updateCi(
            @PathVariable String ciId, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.updateCi(ciId, body, user, request), request);
    }

    @DeleteMapping("/api/v1/cmdb/cis/{ciId}")
    public ApiResponse<Map<String, Object>> deleteCi(
            @PathVariable String ciId, @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.deleteOrOfflineCi(ciId, body, user, request), request);
    }

    @PatchMapping("/api/v1/cmdb/netdevs/{ciId}")
    public ApiResponse<Map<String, Object>> updateNetdevOwner(
            @PathVariable String ciId, @RequestBody NetdevOwnerBody body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        if (body == null) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED);
        }
        return ApiResponse.success(
                cmdb.updateNetdevOwner(ciId, body.row_version(), body.owner_user_id(), user, request), request);
    }

    @PostMapping("/api/v1/cmdb/relations")
    public ApiResponse<Map<String, Object>> createRelation(
            @RequestBody Map<String, Object> body, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.createRelation(body, user, request), request);
    }

    @DeleteMapping("/api/v1/cmdb/relations/{relId}")
    public ApiResponse<Map<String, Object>> deleteRelation(@PathVariable String relId, HttpServletRequest request) {
        RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbWrite(user);
        return ApiResponse.success(cmdb.deleteRelation(relId, user, request), request);
    }

    @GetMapping("/api/v1/cmdb/quality")
    public ApiResponse<Map<String, Object>> quality(
            @RequestParam(name = "biz_id", required = false) String bizId,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireCmdbRead(user);
        return ApiResponse.success(cmdb.getQuality(bizId, from, to), request);
    }

    @GetMapping("/api/v1/cmdb/options")
    public ApiResponse<List<Map<String, Object>>> options(
            @RequestParam String kind,
            @RequestParam(name = "catalog_id", required = false) String catalogId,
            @RequestParam(name = "biz_id", required = false) String bizId,
            HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        access.requireTicketOptions(user);
        return ApiResponse.success(cmdb.listOptions(kind, catalogId, bizId), request);
    }
}
