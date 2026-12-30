package com.centralops.p5;

import com.centralops.common.RequestContext;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 主端口对外网关入口（/gw/*），与 mock 同端口行为对齐。 */
@RestController
public class P5GatewayController {
    private final P5ProxyService proxy;

    public P5GatewayController(P5ProxyService proxy) {
        this.proxy = proxy;
    }

    @RequestMapping("/gw/**")
    public void gateway(HttpServletRequest request, HttpServletResponse response) throws IOException {
        RequestContext.read(request);
        proxy.proxyGateway(request, response);
    }
}
