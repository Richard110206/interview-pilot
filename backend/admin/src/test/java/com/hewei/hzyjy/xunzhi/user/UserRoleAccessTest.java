package com.hewei.hzyjy.xunzhi.user;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.user.dao.entity.AdminPermission;
import com.hewei.hzyjy.xunzhi.user.dao.mapper.*;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.junit.jupiter.api.Assertions.*;
class UserRoleAccessTest {
    @Test void ordinaryUserCannotGrantReviewPermission() {
        var permissions=mock(AdminPermissionMapper.class);var users=mock(UserMapper.class);
        var service=new UserRoleService(permissions,users);
        assertThrows(ClientException.class,()->service.setReviewer(new UserContext(1L,"ordinary"),"target",true));
        verifyNoInteractions(users);verify(permissions,never()).insert(any(AdminPermission.class));
    }
    @Test void reviewerCanReviewButCannotAdministerRoles() {
        var permissions=mock(AdminPermissionMapper.class);var permission=new AdminPermission();permission.setIsAdmin(0);permission.setIsReviewer(1);
        when(permissions.selectOne(any())).thenReturn(permission);
        var service=new UserRoleService(permissions,mock(UserMapper.class));var user=new UserContext(2L,"reviewer");
        assertDoesNotThrow(()->service.requireReviewer(user));assertThrows(ClientException.class,()->service.requireAdmin(user));
        permission.setIsReviewer(0);assertThrows(ClientException.class,()->service.requireReviewer(user));
    }
}
