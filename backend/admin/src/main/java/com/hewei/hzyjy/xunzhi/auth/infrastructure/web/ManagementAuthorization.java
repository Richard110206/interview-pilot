package com.hewei.hzyjy.xunzhi.auth.infrastructure.web;
import com.hewei.hzyjy.xunzhi.auth.application.CurrentUserService;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import jakarta.servlet.http.*;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;

@Configuration
@RequiredArgsConstructor
public class ManagementAuthorization implements WebMvcConfigurer {
    private final CurrentUserService current;
    private final UserRoleService roles;
    @Override public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override public boolean preHandle(HttpServletRequest request,HttpServletResponse response,Object handler) {
                if(!(handler instanceof HandlerMethod method) || "OPTIONS".equals(request.getMethod()))return true;
                String type=method.getBeanType().getSimpleName();
                boolean admin=type.equals("AiPropertiesController") && !method.getMethod().getName().equals("getAvailableAiModels")
                        || type.equals("AgentPropertiesController")
                        || type.equals("QuestionBankController") && !"GET".equals(request.getMethod());
                if(admin) {
                    var principal=current.requireCurrentPrincipal();
                    roles.requireAdmin(new UserContext(principal.getUserId(),principal.getUsername()));
                }
                return true;
            }
        }).addPathPatterns("/api/xunzhi/v1/**").order(10);
    }
}
