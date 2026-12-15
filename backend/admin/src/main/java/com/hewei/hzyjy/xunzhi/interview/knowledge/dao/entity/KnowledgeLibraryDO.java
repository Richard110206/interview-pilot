package com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity;
import com.baomidou.mybatisplus.annotation.*;
import java.util.Date;
import lombok.Data;
@Data
@TableName("knowledge_library")
public class KnowledgeLibraryDO {
    @TableId(type=IdType.AUTO) private Long id;
    private Long ownerId;
    private String name;
    private String activeName;
    private String description;
    private Date createTime;
    private Integer delFlag;
}
