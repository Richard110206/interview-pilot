package com.hewei.hzyjy.xunzhi.interview.direct;

import com.alibaba.fastjson2.JSON;
import com.hewei.hzyjy.xunzhi.agent.application.BusinessAgentScene;
import com.hewei.hzyjy.xunzhi.ai.dao.entity.AiPropertiesDO;
import com.hewei.hzyjy.xunzhi.ai.service.AiPropertiesService;
import com.hewei.hzyjy.xunzhi.interview.knowledge.rag.KnowledgeRagService;
import com.hewei.hzyjy.xunzhi.interview.learning.InterviewRubric;
import com.hewei.hzyjy.xunzhi.interview.questionbank.rag.QuestionBankRagService;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import java.net.InetSocketAddress;
import java.net.http.HttpTimeoutException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Delivery evidence: real local HTTP deadline and deterministic service-side scoring. */
class InterviewDeliveryContractTest {
    @Test void actualHttpRequestTimesOutWhenProviderNeverResponds() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var executor = Executors.newSingleThreadExecutor();
        var release = new CountDownLatch(1);
        server.setExecutor(executor);
        server.createContext("/chat/completions", exchange -> {
            try { release.await(25, TimeUnit.SECONDS); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            finally { exchange.close(); }
        });
        server.start();
        try {
            var props = new DirectInterviewProperties(); props.setProvider("deepseek");
            var models = mock(AiPropertiesService.class);
            var model = new AiPropertiesDO();
            model.setApiKey("synthetic-test-key"); model.setModelName("timeout-fixture");
            model.setApiUrl("http://127.0.0.1:" + server.getAddress().getPort());
            when(models.getEnabledByAiType("deepseek")).thenReturn(model);
            var bank = mock(QuestionBankRagService.class);
            var knowledge = mock(KnowledgeRagService.class);
            when(bank.searchRelated(anyString(), anyInt())).thenReturn(List.of());
            when(knowledge.searchKnowledge(anyString(), anyInt())).thenReturn(List.of());
            var client = new DirectInterviewAi(props, models, mock(LocalResumeStore.class), bank, knowledge);
            var role = client.binding(BusinessAgentScene.INTERVIEW_ANSWER_EVALUATION);
            assertThrows(HttpTimeoutException.class, () -> client.complete(role, "synthetic answer", null,
                    Map.of("question", "synthetic question")));
        } finally {
            release.countDown(); server.stop(0); executor.shutdownNow();
        }
    }

    @Test void recalculatesProviderScoreFromFourDimensionsAndRejectsFractionalDimensions() {
        var input = JSON.parseObject("{\"relevance\":\"on_topic\",\"score\":99,\"dimensions\":{\"accuracy\":75,\"completeness\":65,\"reasoning\":72,\"expression\":80}}");
        InterviewRubric.apply(input);
        assertEquals(72, input.getIntValue("score"));
        assertEquals("text-v1", input.getString("grading_policy"));
        input.getJSONObject("dimensions").put("accuracy", 75.5);
        assertTrue(InterviewRubric.dimensions(input).isEmpty());
    }
}
