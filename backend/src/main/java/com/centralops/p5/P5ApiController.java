package com.centralops.p5;

import com.centralops.common.AuthSupport;
import com.centralops.common.RequestContext;
import com.centralops.common.UserPrincipal;
import com.centralops.sys.AccessGuard;
import com.centralops.sys.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** P5 业务 API 入口：鉴权与写保护后转发内嵌运行时。 */
@RestController
public class P5ApiController {
    private final P5ProxyService proxy;
    private final AccessGuard access;
    private final SessionService sessions;
    private final boolean demo;

    public P5ApiController(
            P5ProxyService proxy,
            AccessGuard access,
            SessionService sessions,
            @Value("${centralops.env:demo}") String env) {
        this.proxy = proxy;
        this.access = access;
        this.sessions = sessions;
        this.demo = "demo".equalsIgnoreCase(env);
    }

    @RequestMapping("/api/v1/vis/**")
    public void vis(HttpServletRequest request, HttpServletResponse response) throws IOException {
        UserPrincipal user = gate(request, "vis");
        proxy.proxyApi(user, request, response);
    }

    @RequestMapping("/api/v1/rpt/**")
    public void rpt(HttpServletRequest request, HttpServletResponse response) throws IOException {
        UserPrincipal user = gate(request, "rpt");
        proxy.proxyApi(user, request, response);
    }

    @RequestMapping("/api/v1/play/**")
    public void play(HttpServletRequest request, HttpServletResponse response) throws IOException {
        UserPrincipal user = gate(request, "play");
        proxy.proxyApi(user, request, response);
    }

    @RequestMapping("/api/v1/gw/**")
    public void gw(HttpServletRequest request, HttpServletResponse response) throws IOException {
        UserPrincipal user = gate(request, "gw");
        proxy.proxyApi(user, request, response);
    }

    private UserPrincipal gate(HttpServletRequest request, String module) {
        boolean write = !"GET".equalsIgnoreCase(request.getMethod())
                && !"HEAD".equalsIgnoreCase(request.getMethod());
        if (write) {
            RequestContext.forWrite(request, demo, sessions.currentResetEpoch());
        } else {
            RequestContext.read(request);
        }
        UserPrincipal user = AuthSupport.requireUser(request);
        switch (module) {
            case "vis" -> {
                if (write) {
                    access.requireVisWrite(user);
                } else {
                    access.requireVisRead(user);
                }
            }
            case "rpt" -> {
                if (write) {
                    access.requireRptWrite(user, request.getRequestURI());
                } else {
                    access.requireRptRead(user);
                }
            }
            case "play" -> access.requirePlay(user);
            case "gw" -> {
                if (write) {
                    access.requireGwWrite(user, request.getRequestURI(), request.getMethod());
                } else {
                    access.requireGwRead(user);
                }
            }
            default -> access.requireNonGuest(user);
        }
        return user;
    }
}
