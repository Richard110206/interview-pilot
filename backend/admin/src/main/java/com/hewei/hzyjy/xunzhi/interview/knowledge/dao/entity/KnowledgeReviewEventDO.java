package com.hewei.hzyjy.xunzhi.interview.knowledge.dao.entity;
import com.baomidou.mybatisplus.annotation.*;
import java.util.Date;
import lombok.Data;
@Data
@TableName("knowledge_review_event")
public class KnowledgeReviewEventDO {
    @TableId(type=IdType.AUTO) private Long id;
    private Long documentId;
    private Long actorId;
    private String action;
    private String note;
    private Long publicDocumentId;
    private Date createTime;
}
