package com.hewei.hzyjy.xunzhi.user.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.user.dao.entity.AdminPermission;
import com.hewei.hzyjy.xunzhi.user.dao.entity.UserDO;
import com.hewei.hzyjy.xunzhi.user.dao.mapper.AdminPermissionMapper;
import com.hewei.hzyjy.xunzhi.user.dao.mapper.UserMapper;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class UserRoleService {
    private final AdminPermissionMapper permissions;
    private final UserMapper users;

    public record Roles(boolean admin, boolean reviewer, List<String> roles) {}
    public record Member(String username,String realName,Roles permissions) {}
    public List<Member> members(UserContext actor) {
        requireAdmin(actor);
        return users.selectList(Wrappers.<UserDO>lambdaQuery().eq(UserDO::getDelFlag,0).orderByDesc(UserDO::getId).last("LIMIT 200"))
                .stream().map(u->new Member(u.getUsername(),u.getRealName(),roles(u.getUsername()))).toList();
    }

    public Roles roles(String username) {
        AdminPermission p=permissions.selectOne(Wrappers.<AdminPermission>lambdaQuery()
                .eq(AdminPermission::getUsername,username).eq(AdminPermission::getDelFlag,0));
        boolean admin=p!=null && Integer.valueOf(1).equals(p.getIsAdmin());
        boolean reviewer=admin || p!=null && Integer.valueOf(1).equals(p.getIsReviewer());
        return new Roles(admin,reviewer,admin?List.of("USER","REVIEWER","ADMIN"):
                reviewer?List.of("USER","REVIEWER"):List.of("USER"));
    }
    public void requireAdmin(UserContext user) {
        if(user==null || !roles(user.getUsername()).admin()) throw new ClientException("需要管理员权限");
    }
    public void requireReviewer(UserContext user) {
        if(user==null || !roles(user.getUsername()).reviewer()) throw new ClientException("需要审核员权限");
    }
    @Transactional
    public void setReviewer(UserContext actor,String username,boolean enabled) {
        requireAdmin(actor);
        UserDO target=users.selectOne(Wrappers.<UserDO>lambdaQuery().eq(UserDO::getUsername,username).eq(UserDO::getDelFlag,0));
        if(target==null) throw new ClientException("用户不存在");
        AdminPermission p=permissions.selectOne(Wrappers.<AdminPermission>lambdaQuery().eq(AdminPermission::getUserId,target.getId()));
        if(p==null) {
            p=new AdminPermission();p.setUserId(target.getId());p.setUsername(username);
            p.setIsAdmin(0);p.setIsReviewer(enabled?1:0);p.setDelFlag(0);permissions.insert(p);
        } else {
            p.setIsReviewer(enabled?1:0);p.setDelFlag(0);permissions.updateById(p);
        }
    }
}
