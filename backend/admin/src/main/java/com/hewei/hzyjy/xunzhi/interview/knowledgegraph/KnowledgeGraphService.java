package com.hewei.hzyjy.xunzhi.interview.knowledgegraph;

import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONArray;
import com.alibaba.fastjson2.JSONObject;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hewei.hzyjy.xunzhi.ai.dao.entity.AiPropertiesDO;
import com.hewei.hzyjy.xunzhi.ai.service.AiPropertiesService;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.KnowledgeRagService;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.KnowledgeRagService.KnowledgeHit;
import com.hewei.hzyjy.xunzhi.interview.questionbank.dao.entity.QuestionBankDO;
import com.hewei.hzyjy.xunzhi.interview.questionbank.dao.mapper.QuestionBankMapper;
import com.hewei.hzyjy.xunzhi.interview.questionbank.rag.QuestionBankRagService;
import com.hewei.hzyjy.xunzhi.interview.questionbank.rag.QuestionBankRagService.QuestionBankHit;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import lombok.extern.slf4j.Slf4j;
import org.neo4j.driver.Driver;
import org.neo4j.driver.GraphDatabase;
import org.neo4j.driver.Record;
import org.neo4j.driver.Session;
import org.neo4j.driver.Values;
import org.springframework.stereotype.Service;

/**
 * 知识图谱服务：以 Neo4j 存储岗位-技能-题目-知识点图谱。
 *
 * 数据来源分两层，保证可追溯：
 * 1. 确定性关系：岗位、技能标签、题目直接来自 MySQL 题库，MERGE 幂等写入；
 * 2. 模型抽取关系：逐题调用已配置的 DeepSeek 从题干与参考答案抽取知识点实体与
 *    SPO 三元组，服务端做 NFKC 归一化、长度与白名单校验后入库，抽样失败只跳过该题。
 *
 * 检索融合：向量检索命中作为种子，沿 TESTS-共享知识点 一跳扩展同主题题目，
 * 图谱不可用时退化为纯向量结果。
 */
@Service
@Slf4j
public class KnowledgeGraphService {

    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).build();

    private final KnowledgeGraphProperties properties;
    private final QuestionBankMapper questionBankMapper;
    private final QuestionBankRagService questionBankRag;
    private final KnowledgeRagService knowledgeRag;
    private final AiPropertiesService models;

    private volatile Driver driver;

    public KnowledgeGraphService(KnowledgeGraphProperties properties,
                                 QuestionBankMapper questionBankMapper,
                                 QuestionBankRagService questionBankRag,
                                 KnowledgeRagService knowledgeRag,
                                 AiPropertiesService models) {
        this.properties = properties;
        this.questionBankMapper = questionBankMapper;
        this.questionBankRag = questionBankRag;
        this.knowledgeRag = knowledgeRag;
        this.models = models;
    }

    /** 建图结果统计，用于报告与核对。 */
    public record BuildStats(int questions, int extractFailures, int entities, int triples,
                             int skippedTriples, Map<String, Long> nodeCounts, Map<String, Long> relCounts) {}

    /** 融合检索单条结果：向量或图谱来源的题目与依据。 */
    public record FusedHit(Long id, double score, String category, String skillTag,
                           Integer difficulty, String questionText, String source, List<String> via) {}

    public boolean isEnabled() {
        return properties.isEnabled();
    }

    private Driver driver() {
        if (!properties.isEnabled()) {
            throw new ClientException("知识图谱未启用，请在环境变量中配置 XUNZHI_KNOWLEDGE_GRAPH_ENABLED=true 与 Neo4j 连接");
        }
        Driver local = driver;
        if (local == null) {
            synchronized (this) {
                if (driver == null) {
                    if (StrUtil.isBlank(properties.getPassword())) {
                        throw new ClientException("知识图谱缺少 Neo4j 密码（NEO4J_PASSWORD）");
                    }
                    Driver created = GraphDatabase.driver(properties.getUri(),
                            org.neo4j.driver.AuthTokens.basic(properties.getUsername(), properties.getPassword()));
                    created.verifyConnectivity();
                    driver = created;
                }
                local = driver;
            }
        }
        return local;
    }

    private Session session() {
        return driver().session(org.neo4j.driver.SessionConfig.forDatabase(properties.getDatabase()));
    }

    @PreDestroy
    void close() {
        if (driver != null) {
            driver.close();
        }
    }

    /**
     * 全量重建图谱：先幂等写入题库确定性关系，再清空旧抽取结果后逐题重新抽取。
     */
    public BuildStats build(Integer limit) {
        List<QuestionBankDO> questions = questionBankMapper.selectList(
                Wrappers.<QuestionBankDO>lambdaQuery()
                        .eq(QuestionBankDO::getStatus, 1)
                        .eq(QuestionBankDO::getDelFlag, 0)
                        .orderByAsc(QuestionBankDO::getId));
        if (limit != null && limit > 0 && questions.size() > limit) {
            questions = questions.subList(0, limit);
        }
        if (questions.isEmpty()) {
            throw new ClientException("题库中没有启用中的题目，无法建图");
        }
        AiPropertiesDO model = requireModel();
        try (Session s = session()) {
            // 1) 确定性关系：岗位-技能-题目，全部 MERGE 幂等
            List<Map<String, Object>> rows = new ArrayList<>();
            for (QuestionBankDO q : questions) {
                Map<String, Object> row = new HashMap<>();
                row.put("category", StrUtil.blankToDefault(q.getCategory(), "未分类"));
                row.put("skill", StrUtil.blankToDefault(q.getSkillTag(), "通用"));
                row.put("id", q.getId());
                row.put("text", q.getQuestionText());
                rows.add(row);
            }
            s.executeWrite(tx -> {
                tx.run("""
                        UNWIND $rows AS row
                        MERGE (p:Position {name: row.category})
                        MERGE (sk:Skill {name: row.skill})
                        MERGE (q:Question {id: row.id})
                        SET q.text = row.text
                        MERGE (p)-[:COVERS]->(sk)
                        MERGE (sk)-[:HAS_QUESTION]->(q)
                        """, Values.value(Map.of("rows", rows)));
                return null;
            });
            // 2) 清空上一次的抽取结果，避免残留（确定性关系不删）
            s.executeWrite(tx -> {
                tx.run("MATCH ()-[r:TESTS|RELATES]->() DELETE r");
                tx.run("MATCH (kp:KnowledgePoint) DELETE kp");
                return null;
            });
            // 3) 逐题抽取并入库
            int entities = 0, triples = 0, skipped = 0, failures = 0;
            for (int i = 0; i < questions.size(); i++) {
                QuestionBankDO q = questions.get(i);
                try {
                    Extraction ex = extract(q, model);
                    entities += ex.entityNames().size();
                    triples += ex.triples().size();
                    skipped += ex.skipped();
                    persistExtraction(s, q.getId(), ex);
                } catch (Exception e) {
                    failures++;
                    log.warn("题目 {} 知识点抽取失败，跳过：{}", q.getId(), e.getMessage());
                }
                if (i % 20 == 19) {
                    log.info("知识图谱抽取进度 {}/{}", i + 1, questions.size());
                }
            }
            return new BuildStats(questions.size(), failures, entities, triples, skipped,
                    nodeCounts(s), relCounts(s));
        }
    }

    private void persistExtraction(Session s, Long questionId, Extraction ex) {
        s.executeWrite(tx -> {
            if (!ex.entityNames().isEmpty()) {
                tx.run("""
                        UNWIND $names AS name
                        MATCH (q:Question {id: $qid})
                        MERGE (kp:KnowledgePoint {name: name})
                        MERGE (q)-[:TESTS]->(kp)
                        """, Values.value(Map.of("names", ex.entityNames(), "qid", questionId)));
            }
            if (!ex.triples().isEmpty()) {
                tx.run("""
                        UNWIND $triples AS t
                        MERGE (h:KnowledgePoint {name: t.head})
                        MERGE (tt:KnowledgePoint {name: t.tail})
                        MERGE (h)-[r:RELATES {type: t.rel}]->(tt)
                        """, Values.value(Map.of("triples", ex.triples())));
            }
            return null;
        });
    }

    /** 知识块图谱化统计。 */
    public record ChunkBuildStats(int tags, int chunks, int extractFailures, int entities,
                                  int triples, int skippedTriples,
                                  Map<String, Long> nodeCounts, Map<String, Long> relCounts) {}

    /**
     * 知识块图谱化：按题库技能标签做语义检索采样（抽的是 RAG 检索真实会命中的块），
     * 逐块抽取知识点与三元组，写入 Chunk 节点及 COVERS_KP 关系。
     * Chunk 与 Question 共享 KnowledgePoint 节点空间，形成题目-知识点-文档块的跨源关联。
     * 幂等：重跑前清空上一次的 Chunk 层（题目侧 TESTS/RELATES 不动）。
     */
    public ChunkBuildStats buildFromChunks(Integer perTag, Long userId) {
        List<String> tags = questionBankMapper.selectList(
                        Wrappers.<QuestionBankDO>lambdaQuery()
                                .select(QuestionBankDO::getSkillTag)
                                .eq(QuestionBankDO::getStatus, 1)
                                .eq(QuestionBankDO::getDelFlag, 0)
                                .groupBy(QuestionBankDO::getSkillTag))
                .stream().map(QuestionBankDO::getSkillTag)
                .filter(StrUtil::isNotBlank).distinct().sorted().toList();
        if (tags.isEmpty()) {
            throw new ClientException("题库没有技能标签可用作采样查询");
        }
        int per = perTag == null || perTag <= 0 ? 20 : Math.min(perTag, 50);
        AiPropertiesDO model = requireModel();
        try (Session s = session()) {
            Map<String, KnowledgeHit> picked = new LinkedHashMap<>();
            for (String tag : tags) {
                for (KnowledgeHit hit : knowledgeRag.searchForUser(tag, per, userId, 5L)) {
                    picked.putIfAbsent(hit.chunkKey(), hit);
                }
            }
            if (picked.isEmpty()) {
                throw new ClientException("知识库采样为空：请确认 lib5 已有可检索文档");
            }
            s.executeWrite(tx -> {
                tx.run("MATCH ()-[r:COVERS_KP]->() DELETE r");
                tx.run("MATCH (c:Chunk) DETACH DELETE c");
                return null;
            });
            int entities = 0, triples = 0, skipped = 0, failures = 0, i = 0;
            for (KnowledgeHit hit : picked.values()) {
                try {
                    Extraction ex = extractChunk(hit, model);
                    entities += ex.entityNames().size();
                    triples += ex.triples().size();
                    skipped += ex.skipped();
                    persistChunk(s, hit, ex);
                } catch (Exception e) {
                    failures++;
                    log.warn("知识块 {} 抽取失败，跳过：{}", hit.chunkKey(), e.getMessage());
                }
                if (++i % 50 == 0) {
                    log.info("知识块图谱化进度 {}/{}", i, picked.size());
                }
            }
            return new ChunkBuildStats(tags.size(), picked.size(), failures, entities, triples,
                    skipped, nodeCounts(s), relCounts(s));
        }
    }

    private void persistChunk(Session s, KnowledgeHit hit, Extraction ex) {
        s.executeWrite(tx -> {
            tx.run("""
                    MERGE (c:Chunk {key: $key})
                    SET c.doc = $doc, c.heading = $heading
                    """, Values.parameters("key", hit.chunkKey(), "doc", hit.documentId(),
                    "heading", StrUtil.nullToEmpty(hit.heading())));
            if (!ex.entityNames().isEmpty()) {
                tx.run("""
                        UNWIND $names AS name
                        MATCH (c:Chunk {key: $key})
                        MERGE (kp:KnowledgePoint {name: name})
                        MERGE (c)-[:COVERS_KP]->(kp)
                        """, Values.parameters("names", ex.entityNames(), "key", hit.chunkKey()));
            }
            if (!ex.triples().isEmpty()) {
                tx.run("""
                        UNWIND $triples AS t
                        MERGE (h:KnowledgePoint {name: t.head})
                        MERGE (tt:KnowledgePoint {name: t.tail})
                        MERGE (h)-[r:RELATES {type: t.rel}]->(tt)
                        """, Values.parameters("triples", ex.triples()));
            }
            return null;
        });
    }

    /** 抽取中间结果：通过校验的实体名与三元组，及被过滤掉的三元组数。 */
    private record Extraction(List<String> entityNames, List<Map<String, Object>> triples, int skipped) {}

    private Extraction extract(QuestionBankDO q, AiPropertiesDO model) throws Exception {
        String source = StrUtil.nullToEmpty(q.getQuestionText());
        String answer = StrUtil.nullToEmpty(q.getReferenceAnswer());
        if (answer.length() > 1600) {
            answer = answer.substring(0, 1600);
        }
        return extractFromText(model, "题目：" + source + "\n参考答案（节选）：" + answer);
    }

    /** 知识块抽取：输入为知识库块正文（RAG 检索采样命中的块）。 */
    private Extraction extractChunk(KnowledgeHit hit, AiPropertiesDO model) throws Exception {
        String text = StrUtil.nullToEmpty(hit.content());
        if (text.length() > 1200) {
            text = text.substring(0, 1200);
        }
        return extractFromText(model, "知识文本：" + text);
    }

    /** 通用抽取：题库与知识块共用同一套实体/三元组规则与校验。 */
    private Extraction extractFromText(AiPropertiesDO model, String user) throws Exception {
        String content = chatJson(model, """
                你是技术知识点的抽取器，只输出 JSON，不输出任何解释。
                从下面的面试题或知识文本中抽取技术知识点实体，以及实体之间的三元组关系。
                规则：
                1. 实体是具体的技术概念（如 synchronized、B+树、缓存穿透、GMP 调度），不是句子，名称 1-24 个字符，最多 %d 个；
                2. 三元组的 head 和 tail 必须来自实体列表，relation 是 2-10 个字的中文短语（如：底层结构、导致、用于解决、区别于），最多 %d 条；
                3. 只抽文本真实表达的内容，不补充文本外的结论；没有可抽取内容时输出空数组。
                输出格式：{"entities":[{"name":"..."}],"triples":[{"head":"...","relation":"...","tail":"..."}]}
                """.formatted(properties.getMaxEntities(), properties.getMaxTriples()), user);
        JSONObject root = JSON.parseObject(content);
        if (root == null) {
            throw new IllegalStateException("抽取结果不是合法 JSON");
        }
        Set<String> names = new LinkedHashSet<>();
        JSONArray arr = root.getJSONArray("entities");
        if (arr != null) {
            for (Object o : arr) {
                if (o instanceof JSONObject e) {
                    String n = normalizeName(e.getString("name"));
                    if (validName(n)) {
                        names.add(n);
                    }
                }
            }
        }
        List<Map<String, Object>> triples = new ArrayList<>();
        int skipped = 0;
        JSONArray ts = root.getJSONArray("triples");
        if (ts != null) {
            for (Object o : ts) {
                if (!(o instanceof JSONObject t)) {
                    continue;
                }
                String head = normalizeName(t.getString("head"));
                String tail = normalizeName(t.getString("tail"));
                String rel = normalizeName(t.getString("relation"));
                if (head == null || tail == null || head.equals(tail) || !names.contains(head) || !names.contains(tail)
                        || rel == null || rel.length() < 1 || rel.length() > 12) {
                    skipped++;
                    continue;
                }
                if (triples.size() >= properties.getMaxTriples()) {
                    skipped++;
                    continue;
                }
                triples.add(Map.of("head", head, "rel", rel, "tail", tail));
            }
        }
        return new Extraction(List.copyOf(names), triples, skipped);
    }

    /** 实体名清洗：NFKC 归一化（PDF 变体字符）并去首尾标点空白，拒绝句子式名称。 */
    static String normalizeName(String raw) {
        if (raw == null) {
            return null;
        }
        String s = Normalizer.normalize(raw.trim(), Normalizer.Form.NFKC);
        return s.replaceAll("^[\"'“”‘’·、,，。;；:：\\s\\-—]+|[\"'“”‘’·、,，。;；:：\\s\\-—]+$", "");
    }

    static boolean validName(String n) {
        return n != null && !n.isBlank() && n.length() <= 24 && !n.contains("\n")
                && !n.contains("？") && !n.contains("?");
    }

    private String chatJson(AiPropertiesDO model, String system, String user) throws Exception {
        String base = StrUtil.blankToDefault(model.getApiUrl(), "https://api.deepseek.com").replaceAll("/+$", "");
        JSONObject payload = new JSONObject();
        payload.put("model", model.getModelName());
        payload.put("messages", List.of(Map.of("role", "system", "content", system),
                Map.of("role", "user", "content", user)));
        payload.put("response_format", Map.of("type", "json_object"));
        payload.put("thinking", Map.of("type", "disabled"));
        payload.put("temperature", 0.0);
        payload.put("max_tokens", 1200);
        payload.put("stream", false);
        HttpRequest request = HttpRequest.newBuilder(URI.create(base + "/chat/completions"))
                .timeout(Duration.ofSeconds(properties.getExtractTimeoutSeconds()))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + model.getApiKey())
                .POST(HttpRequest.BodyPublishers.ofString(payload.toJSONString(), StandardCharsets.UTF_8)).build();
        HttpResponse<String> response = HTTP.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() != 200) {
            throw new IllegalStateException("抽取请求失败 HTTP " + response.statusCode());
        }
        JSONObject root = JSON.parseObject(response.body());
        JSONArray choices = root == null ? null : root.getJSONArray("choices");
        if (choices == null || choices.isEmpty()) {
            throw new IllegalStateException("抽取未返回结果");
        }
        return choices.getJSONObject(0).getJSONObject("message").getString("content");
    }

    private AiPropertiesDO requireModel() {
        AiPropertiesDO model = models.getEnabledByAiType("deepseek");
        if (model == null || StrUtil.isBlank(model.getApiKey()) || StrUtil.isBlank(model.getModelName())) {
            throw new ClientException("知识图谱抽取需要一个已启用、已填写密钥和模型名称的 DeepSeek 配置");
        }
        return model;
    }

    /** 图谱统计：节点与关系按类型计数。 */
    public Map<String, Object> stats() {
        try (Session s = session()) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("nodes", nodeCounts(s));
            out.put("relationships", relCounts(s));
            return out;
        }
    }

    private Map<String, Long> nodeCounts(Session s) {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (Record r : s.run("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS c ORDER BY label").list()) {
            counts.put(r.get("label").asString(), r.get("c").asLong());
        }
        return counts;
    }

    private Map<String, Long> relCounts(Session s) {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (Record r : s.run("MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c ORDER BY t").list()) {
            counts.put(r.get("t").asString(), r.get("c").asLong());
        }
        return counts;
    }

    /**
     * 单题图谱上下文：该题考察的知识点、每个知识点的关联知识点与同考点兄弟题。
     */
    public Map<String, Object> questionContext(long questionId) {
        try (Session s = session()) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("questionId", questionId);
            Record q = s.run("MATCH (q:Question {id:$id}) RETURN q.text AS text", Values.parameters("id", questionId))
                    .list().stream().findFirst().orElse(null);
            if (q == null) {
                throw new ClientException("题目 " + questionId + " 不在图谱中，请先建图");
            }
            out.put("text", q.get("text").asString());
            List<Map<String, Object>> points = new ArrayList<>();
            for (Record r : s.run("""
                    MATCH (q:Question {id:$id})-[:TESTS]->(kp:KnowledgePoint)
                    OPTIONAL MATCH (kp)-[rel:RELATES]-(other:KnowledgePoint)
                    RETURN kp.name AS name, collect(DISTINCT other.name) AS related, collect(DISTINCT type(rel)) AS relTypes
                    ORDER BY name
                    """, Values.parameters("id", questionId)).list()) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("name", r.get("name").asString());
                p.put("related", r.get("related").asList(v -> v.asString()));
                points.add(p);
            }
            out.put("knowledgePoints", points);
            List<Map<String, Object>> siblings = new ArrayList<>();
            for (Record r : s.run("""
                    MATCH (q:Question {id:$id})-[:TESTS]->(kp:KnowledgePoint)<-[:TESTS]-(sib:Question)
                    WHERE sib.id <> $id
                    WITH sib, collect(DISTINCT kp.name) AS via
                    RETURN sib.id AS id, sib.text AS text, via ORDER BY size(via) DESC LIMIT 10
                    """, Values.parameters("id", questionId)).list()) {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("id", r.get("id").asLong());
                p.put("text", r.get("text").asString());
                p.put("via", r.get("via").asList(v -> v.asString()));
                siblings.add(p);
            }
            out.put("siblingQuestions", siblings);
            return out;
        }
    }

    /**
     * 纯图谱检索：查询与知识点做词面实体链接（NFKC 归一化后名称包含匹配，
     * 名称至少 2 字符避免误链），沿 TESTS 找考察这些知识点的题目，按链接命中数排序。
     * 查询未链接到任何知识点时返回空列表——这是该方法的真实覆盖边界，调用方如实呈现。
     */
    public List<FusedHit> graphSearch(String query, Integer topK) {
        if (StrUtil.isBlank(query)) {
            throw new ClientException("检索词不能为空");
        }
        int top = topK == null || topK <= 0 ? 8 : Math.min(topK, 20);
        String normalized = Normalizer.normalize(query.trim(), Normalizer.Form.NFKC);
        List<String> names = new ArrayList<>();
        try (Session s = session()) {
            for (Record r : s.run("MATCH (kp:KnowledgePoint) RETURN kp.name AS name").list()) {
                String name = r.get("name").asString();
                if (name != null && name.length() >= 2 && normalized.contains(Normalizer.normalize(name, Normalizer.Form.NFKC))) {
                    names.add(name);
                }
                if (names.size() >= 40) {
                    break; // 防御性上限：一条查询理论上不应链接到过多知识点
                }
            }
            if (names.isEmpty()) {
                return List.of();
            }
            List<Long> ranked = new ArrayList<>();
            for (Record r : s.run("""
                    UNWIND $names AS name
                    MATCH (kp:KnowledgePoint {name: name})<-[:TESTS]-(q:Question)
                    WITH q, count(DISTINCT kp) AS hits
                    ORDER BY hits DESC, q.id ASC LIMIT $limit
                    RETURN q.id AS id
                    """, Values.parameters("names", names, "limit", top)).list()) {
                ranked.add(r.get("id").asLong());
            }
            return enrich(ranked, "graph");
        }
    }

    /**
     * RRF 融合检索：score(d)=Σ 1/(k+rank_i(d))，只融合排名、不比较分数，
     * 因此向量（余弦）、图谱（链接命中）两路天然可比；k 默认 60（RRF 标准常数）。
     * 任一路失败仅降级为剩余路，全部失败返回空。
     */
    public List<FusedHit> rrfSearch(String query, Integer topK, Integer rrfK, Integer depth) {
        if (StrUtil.isBlank(query)) {
            throw new ClientException("检索词不能为空");
        }
        int top = topK == null || topK <= 0 ? 8 : Math.min(topK, 20);
        int k = rrfK == null || rrfK <= 0 ? 60 : Math.min(rrfK, 1000);
        int candidateDepth = depth == null || depth <= 0 ? 8 : Math.min(depth, 20);
        List<List<Long>> lists = new ArrayList<>();
        try {
            lists.add(questionBankRag.searchRelated(query, candidateDepth).stream()
                    .map(QuestionBankHit::id).toList());
        } catch (Exception e) {
            log.warn("RRF 向量路失败，降级：{}", e.getMessage());
        }
        try {
            lists.add(graphSearch(query, candidateDepth).stream().map(FusedHit::id).toList());
        } catch (Exception e) {
            log.warn("RRF 图谱路失败，降级：{}", e.getMessage());
        }
        Map<Long, Double> scores = new LinkedHashMap<>();
        Map<Long, Integer> bestRank = new HashMap<>();
        for (List<Long> list : lists) {
            for (int i = 0; i < list.size(); i++) {
                long id = list.get(i);
                scores.merge(id, 1.0 / (k + i + 1), Double::sum);
                bestRank.merge(id, i + 1, Math::min);
            }
        }
        List<Long> ranked = new ArrayList<>(scores.keySet());
        ranked.sort((a, b) -> {
            int byScore = Double.compare(scores.get(b), scores.get(a));
            return byScore != 0 ? byScore : Long.compare(bestRank.getOrDefault(a, Integer.MAX_VALUE),
                    bestRank.getOrDefault(b, Integer.MAX_VALUE));
        });
        if (ranked.size() > top) {
            ranked = ranked.subList(0, top);
        }
        return enrich(ranked, "rrf");
    }

    /** 按题目 ID 补全展示信息。 */
    private List<FusedHit> enrich(List<Long> ranked, String source) {
        List<FusedHit> out = new ArrayList<>();
        for (Long id : ranked) {
            QuestionBankDO q = questionBankMapper.selectById(id);
            if (q != null) {
                out.add(new FusedHit(id, 0.0, q.getCategory(), q.getSkillTag(), q.getDifficulty(),
                        q.getQuestionText(), source, List.of()));
            }
        }
        return out;
    }

    /**
     * 检索融合：向量检索种子题 + 图谱同知识点一跳扩展。图谱不可用时仅返回向量结果。
     */
    public List<FusedHit> expandSearch(String query, Integer topK, Integer seedCount) {
        if (StrUtil.isBlank(query)) {
            throw new ClientException("检索词不能为空");
        }
        int top = topK == null || topK <= 0 ? properties.getFusionTopK() : Math.min(topK, 20);
        int seeds = seedCount == null || seedCount <= 0 ? properties.getFusionSeeds() : Math.min(seedCount, 10);
        List<QuestionBankHit> vectorHits = questionBankRag.searchRelated(query, seeds);
        List<FusedHit> out = new ArrayList<>();
        Set<Long> seen = new LinkedHashSet<>();
        for (QuestionBankHit h : vectorHits) {
            if (seen.add(h.id())) {
                out.add(new FusedHit(h.id(), h.score(), h.category(), h.skillTag(), h.difficulty(),
                        h.questionText(), "vector", List.of()));
            }
        }
        if (!vectorHits.isEmpty()) {
            try (Session s = session()) {
                List<Long> seedIds = vectorHits.stream().map(QuestionBankHit::id).toList();
                for (Record r : s.run("""
                        UNWIND $seeds AS sid
                        MATCH (:Question {id: sid})-[:TESTS]->(kp:KnowledgePoint)<-[:TESTS]-(sib:Question)
                        WHERE NOT sib.id IN $seeds
                        WITH sib, collect(DISTINCT kp.name) AS via
                        RETURN sib.id AS id, via ORDER BY size(via) DESC LIMIT $limit
                        """, Values.value(Map.of("seeds", seedIds, "limit", top))).list()) {
                    Long id = r.get("id").asLong();
                    if (!seen.contains(id) && out.size() < top) {
                        QuestionBankDO q = questionBankMapper.selectById(id);
                        if (q != null) {
                            out.add(new FusedHit(id, 0.0, q.getCategory(), q.getSkillTag(), q.getDifficulty(),
                                    q.getQuestionText(), "graph", r.get("via").asList(v -> v.asString())));
                            seen.add(id);
                        }
                    }
                }
            } catch (Exception e) {
                log.warn("图谱扩展失败，融合检索退化为纯向量结果：{}", e.getMessage());
            }
        }
        return out;
    }
}
