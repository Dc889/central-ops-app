package com.centralops.cmdb;

import com.centralops.common.ApiResponse;
import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class CmdbController {
    private final CmdbService cmdb;
    private final SessionService sessions;

    public CmdbController(CmdbService cmdb, SessionService sessions) {
        this.cmdb = cmdb;
        this.sessions = sessions;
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
        sessions.requireCmdbRead(user);
        return ApiResponse.success(
                cmdb.listCis(page, pageSize, keyword, sort, ciType, bizId, deviceModel, runStatus), request);
    }

    @GetMapping("/api/v1/cmdb/cis/{ciId}")
    public ApiResponse<Map<String, Object>> getCi(@PathVariable String ciId, HttpServletRequest request) {
        RequestContext.read(request);
        UserPrincipal user = AuthSupport.requireUser(request);
        sessions.requireCmdbRead(user);
        return ApiResponse.success(cmdb.getCi(ciId), request);
    }
}
