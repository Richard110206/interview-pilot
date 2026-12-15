package com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.KnowledgeLibraryDO;
import org.apache.ibatis.annotations.*;
@Mapper
public interface KnowledgeLibraryMapper extends BaseMapper<KnowledgeLibraryDO> {
    @Select("SELECT * FROM knowledge_library WHERE id=#{id} FOR UPDATE")
    KnowledgeLibraryDO lock(@Param("id") Long id);
    @Insert("INSERT IGNORE INTO knowledge_library(owner_id,name,active_name,description) VALUES(#{owner},'我的知识库','我的知识库','个人面试学习资料')")
    int ensureDefault(@Param("owner") Long owner);
}
