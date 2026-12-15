package com.hewei.hzyjy.xunzhi.user.api;

import com.hewei.hzyjy.xunzhi.common.convention.annotation.CurrentUser;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.result.Result;
import com.hewei.hzyjy.xunzhi.common.convention.result.Results;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/xunzhi/v1/users")
public class UserRoleController {
    private final UserRoleService roles;
    public record ReviewerRequest(boolean enabled) {}
    @GetMapping("/me/roles")
    public Result<java.util.Map<String,Object>> current(@CurrentUser UserContext user) {
        var r=roles.roles(user.getUsername());
        return Results.success(java.util.Map.of("userId",user.getUserId(),"admin",r.admin(),"reviewer",r.reviewer(),"roles",r.roles()));
    }
    @GetMapping("/role-members")
    public Result<java.util.List<UserRoleService.Member>> members(@CurrentUser UserContext user) {return Results.success(roles.members(user));}
    @PostMapping("/{username}/reviewer")
    public Result<Void> reviewer(@PathVariable String username,@RequestBody ReviewerRequest request,@CurrentUser UserContext user) {
        roles.setReviewer(user,username,request.enabled());return Results.success();
    }
}
