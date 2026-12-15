package com.hewei.hzyjy.xunzhi.interview.learning;

import com.alibaba.fastjson2.*;
import com.hewei.hzyjy.xunzhi.ai.service.AiPropertiesService;
import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.Map;

@Component @RequiredArgsConstructor
public class ReviewCoachModel {
    private final AiPropertiesService models;
    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    public JSONObject complete(String system, String context) throws Exception {
        var model = models.getEnabledByAiType("deepseek");
        if (model == null || model.getApiKey() == null || model.getApiKey().isBlank()) throw new ClientException("请先配置可用的面试模型");
        String base = model.getApiUrl() == null || model.getApiUrl().isBlank() ? "https://api.deepseek.com" : model.getApiUrl().replaceAll("/+$", "");
        var body = new JSONObject(); body.put("model", model.getModelName());
        body.put("messages", java.util.List.of(Map.of("role", "system", "content", system), Map.of("role", "user", "content", context)));
        body.put("response_format", Map.of("type", "json_object")); body.put("thinking", Map.of("type", "disabled"));
        body.put("temperature", .2); body.put("max_tokens", 4200); body.put("stream", false);
        var request = HttpRequest.newBuilder(URI.create(base + "/chat/completions")).timeout(Duration.ofSeconds(70))
                .header("Authorization", "Bearer " + model.getApiKey()).header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body.toJSONString())).build();
        var response = HTTP.send(request, HttpResponse.BodyHandlers.ofString(java.nio.charset.StandardCharsets.UTF_8));
        if (response.statusCode() != 200) throw new ClientException("回答教练暂时不可用（HTTP " + response.statusCode() + "），请稍后重试");
        var root = JSON.parseObject(response.body()); var choices = root.getJSONArray("choices");
        if (choices == null || choices.isEmpty() || !"stop".equals(choices.getJSONObject(0).getString("finish_reason")))
            throw new ClientException("回答指南未完整生成，请重试");
        return JSON.parseObject(choices.getJSONObject(0).getJSONObject("message").getString("content"));
    }
}
