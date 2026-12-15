package com.hewei.hzyjy.xunzhi.interview.knowledgegraph;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 知识图谱配置。默认关闭：未部署 Neo4j 的环境不受影响，检索融合自动退化为纯向量结果。
 */
@Data
@Component
@ConfigurationProperties(prefix = "xunzhi-agent.knowledge-graph")
public class KnowledgeGraphProperties {

    /**
     * 是否启用知识图谱。需要可访问的 Neo4j 5.x（本机 compose 服务或课程部署实例）。
     */
    private boolean enabled = false;

    /**
     * Bolt 连接地址
     */
    private String uri = "bolt://127.0.0.1:17687";

    private String username = "neo4j";

    /**
     * 密码仅从环境变量注入，不写入配置文件明文。
     */
    private String password = "";

    /**
     * 数据库名（社区版固定 neo4j）
     */
    private String database = "neo4j";

    /**
     * 单题抽取的知识点实体上限
     */
    private int maxEntities = 8;

    /**
     * 单题抽取的三元组上限
     */
    private int maxTriples = 10;

    /**
     * 抽取请求超时（秒）
     */
    private int extractTimeoutSeconds = 45;

    /**
     * 检索融合时向量检索取多少题作为图谱扩展的种子
     */
    private int fusionSeeds = 3;

    /**
     * 融合结果返回的最大题目数
     */
    private int fusionTopK = 8;
}
