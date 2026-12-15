package com.hewei.hzyjy.xunzhi.interview.knowledge.dao.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity.KnowledgeDocumentDO;

/**
 * 知识库文档 Mapper：全部走预编译参数绑定。
 */
public interface KnowledgeDocumentMapper extends BaseMapper<KnowledgeDocumentDO> {
    @org.apache.ibatis.annotations.Select("SELECT * FROM knowledge_document WHERE id=#{id} FOR UPDATE")
    KnowledgeDocumentDO lock(@org.apache.ibatis.annotations.Param("id") Long id);
}
