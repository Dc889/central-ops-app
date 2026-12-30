package com.centralops.sys;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final AuthInterceptor authInterceptor;
    private final WriteSuccessAuditInterceptor writeSuccessAuditInterceptor;

    public WebConfig(AuthInterceptor authInterceptor, WriteSuccessAuditInterceptor writeSuccessAuditInterceptor) {
        this.authInterceptor = authInterceptor;
        this.writeSuccessAuditInterceptor = writeSuccessAuditInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(authInterceptor).addPathPatterns("/api/v1/**");
        registry.addInterceptor(writeSuccessAuditInterceptor).addPathPatterns("/api/v1/**");
    }
}
