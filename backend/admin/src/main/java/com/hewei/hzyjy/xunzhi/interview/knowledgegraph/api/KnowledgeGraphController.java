package com.hewei.hzyjy.xunzhi.interview.knowledgegraph.api;

import com.hewei.hzyjy.xunzhi.common.convention.annotation.CurrentUser;
import com.hewei.hzyjy.xunzhi.common.convention.context.UserContext;
import com.hewei.hzyjy.xunzhi.common.convention.result.Result;
import com.hewei.hzyjy.xunzhi.common.convention.result.Results;
import com.hewei.hzyjy.xunzhi.interview.knowledgegraph.KnowledgeGraphService;
import com.hewei.hzyjy.xunzhi.interview.knowledgegraph.KnowledgeGraphService.BuildStats;
import com.hewei.hzyjy.xunzhi.interview.knowledgegraph.KnowledgeGraphService.FusedHit;
import com.hewei.hzyjy.xunzhi.user.service.UserRoleService;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/**
 * 知识图谱接口：建图与管理员操作需要管理员权限，检索融合与单题上下文对登录用户开放。
 */
@RestController
@RequestMapping("/api/xunzhi/v1/interview/knowledge-graph")
@RequiredArgsConstructor
public class KnowledgeGraphController {

    private final KnowledgeGraphService graph;
    private final UserRoleService roles;

    /** 全量重建知识图谱（逐题调用模型抽取，题量大时耗时数分钟）。limit 仅用于小样本验证。 */
    @PostMapping("/build")
    public Result<BuildStats> build(@RequestParam(required = false) Integer limit,
            @CurrentUser UserContext user) {
        roles.requireAdmin(user);
        return Results.success(graph.build(limit));
    }

    /** 知识块图谱化：按技能标签语义采样知识库块并抽取三元组（默认每标签 20 块）。 */
    @PostMapping("/build-chunks")
    public Result<KnowledgeGraphService.ChunkBuildStats> buildChunks(
            @RequestParam(required = false) Integer perTag,
            @CurrentUser UserContext user) {
        roles.requireAdmin(user);
        return Results.success(graph.buildFromChunks(perTag, user.getUserId()));
    }

    @GetMapping("/stats")
    public Result<Map<String, Object>> stats(@CurrentUser UserContext user) {
        return Results.success(graph.stats());
    }

    /** 单题图谱上下文：考察知识点、关联知识点与同考点兄弟题。 */
    @GetMapping("/question/{id}/context")
    public Result<Map<String, Object>> context(@PathVariable Long id, @CurrentUser UserContext user) {
        return Results.success(graph.questionContext(id));
    }

    /** 检索融合：向量种子 + 图谱同知识点扩展。 */
    @GetMapping("/expand-search")
    public Result<List<FusedHit>> expandSearch(@RequestParam String query,
            @RequestParam(required = false) Integer topK,
            @RequestParam(required = false) Integer seedCount,
            @CurrentUser UserContext user) {
        return Results.success(graph.expandSearch(query, topK, seedCount));
    }

    /** 纯图谱检索：查询词面链接知识点后沿 TESTS 找题。 */
    @GetMapping("/graph-search")
    public Result<List<FusedHit>> graphSearch(@RequestParam String query,
            @RequestParam(required = false) Integer topK,
            @CurrentUser UserContext user) {
        return Results.success(graph.graphSearch(query, topK));
    }

    /** RRF 融合检索（向量 + 图谱两路倒排融合，k 默认 60）。 */
    @GetMapping("/rrf-search")
    public Result<List<FusedHit>> rrfSearch(@RequestParam String query,
            @RequestParam(required = false) Integer topK,
            @RequestParam(required = false) Integer rrfK,
            @CurrentUser UserContext user) {
        return Results.success(graph.rrfSearch(query, topK, rrfK, null));
    }
}
