package com.hewei.hzyjy.xunzhi.interview.flow.answer;

import com.hewei.hzyjy.xunzhi.agent.application.*;
import com.hewei.hzyjy.xunzhi.agent.dao.entity.AgentPropertiesDO;
import com.hewei.hzyjy.xunzhi.interview.api.io.req.InterviewAnswerReqDTO;
import com.hewei.hzyjy.xunzhi.interview.application.flow.InterviewFlowStateMachine;
import com.hewei.hzyjy.xunzhi.interview.application.rule.InterviewFollowUpRuleService;
import com.hewei.hzyjy.xunzhi.interview.application.runtime.*;
import com.hewei.hzyjy.xunzhi.interview.service.InterviewQuestionCacheService;
import com.hewei.hzyjy.xunzhi.interview.service.model.InterviewFlowState;
import com.hewei.hzyjy.xunzhi.interview.shared.InterviewResponseParser;
import org.junit.jupiter.api.*;
import org.mockito.*;
import org.redisson.api.RLock;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InterviewConversationTest {
    @Mock BusinessAgentResolver agents;
    @Mock InterviewQuestionCacheService cache;
    @Mock InterviewEvaluationService evaluation;
    @Mock InterviewFollowUpService followups;
    @Spy InterviewResponseParser parser = new InterviewResponseParser();
    @Mock InterviewFlowStateMachine flow;
    @Mock InterviewAnswerIdempotencyService idempotency;
    @Mock InterviewQuestionLockService locks;
    @Mock InterviewFollowUpRuleService rules;
    @Mock InterviewTurnRepairService repair;
    @Mock InterviewSessionRuntimeSnapshotService snapshots;
    @Mock InterviewSessionRuntimeRehydrateService rehydrate;
    @InjectMocks InterviewAnswerPipeline pipeline;
    AutoCloseable mocks;
    @BeforeEach void setup() throws Exception {
        mocks=MockitoAnnotations.openMocks(this);
        var state=new InterviewFlowState();state.setCurrentIndex(0);state.setCurrentQuestionNumber("1");
        state.setTotalQuestions(3);state.setFollowUpCount(0);state.setMaxFollowUp(2);state.setStatus("ASKING");
        when(flow.current("s")).thenReturn(state);
        when(flow.currentQuestionNumber(state)).thenReturn("1");
        when(cache.getQuestionByNumber("s","1")).thenReturn("请说明事务的原子性。");
        when(cache.getSessionTotalScore("s")).thenReturn(40);
        when(locks.acquire("s","1")).thenReturn(mock(RLock.class));
        when(idempotency.tryStart(eq("s"),anyString())).thenReturn(InterviewAnswerIdempotencyService.TryStartResult.newRequest());
        when(agents.resolveRequired(BusinessAgentScene.INTERVIEW_ANSWER_EVALUATION)).thenReturn(new AgentPropertiesDO());
    }
    @AfterEach void close() throws Exception { mocks.close(); }
    private com.hewei.hzyjy.xunzhi.interview.api.io.resp.InterviewAnswerRespDTO answer(String text) {
        var request=new InterviewAnswerReqDTO();request.setQuestionNumber("1");request.setAnswerContent(text);request.setRequestId("r");
        return pipeline.execute("s",request);
    }
    @Test void unrelatedAnswerKeepsQuestionAndDoesNotCommitScoreOrTurn() {
        when(evaluation.evaluateAnswer(anyString(),anyString(),anyString(),anyString(),anyString(),any()))
            .thenReturn(Map.of("score",0,"relevance","off_topic"));
        var response=answer("今天中午想吃面条");
        assertTrue(response.getIsSuccess());assertTrue(response.getRetainedQuestion());
        assertEquals("1",response.getNextQuestionNumber());assertNull(response.getScore());assertEquals(40,response.getTotalScore());
        verify(cache,never()).addSessionScore(anyString(),anyInt());
        verify(flow,never()).advanceMainQuestion(anyString());
        verify(snapshots,never()).refreshAfterAnswerCommitted(anyString(),anyString(),any());
        verify(cache).restoreInterviewFlow(eq("s"),argThat(s->"1".equals(s.getCurrentQuestionNumber()) && "ASKING".equals(s.getStatus())));
        verify(idempotency).markSucceeded("s","r",response);
    }
    @Test void acknowledgmentDoesNotCallTheModelOrAdvance() {
        assertTrue(answer("嗯，好的。").getRetainedQuestion());
        verifyNoInteractions(evaluation);verify(flow,never()).advanceMainQuestion(anyString());
    }
    @Test void explicitDeclineSkipsWithoutGeneratingAFollowup() {
        var response=answer("这题我说不上来了，跳过吧");
        assertTrue(response.getIsSuccess());assertTrue(response.getFinished());assertEquals(0,response.getScore());
        verifyNoInteractions(evaluation,followups);verify(flow).advanceMainQuestion("s");verify(cache).addSessionScore("s",0);
    }
    @Test void incorrectButRelatedAnswerIsGradedAndGetsAReaction() {
        when(evaluation.evaluateAnswer(anyString(),anyString(),anyString(),anyString(),anyString(),any()))
            .thenReturn(Map.of("score",10,"relevance","on_topic","spoken_reaction","你提到了提交，我们再看一下失败的情况。"));
        var response=answer("事务原子性就是提交后永远不会回滚");
        assertTrue(response.getIsSuccess());assertNotEquals(true,response.getRetainedQuestion());assertEquals(10,response.getScore());
        assertTrue(response.getSpokenReply().contains("提交"));verify(cache).addSessionScore("s",10);
    }
    @Test void technicalNegationsDoNotAccidentallySkip() {
        assertFalse(InterviewConversationPolicy.isSkip("不会发生脏读，因为隔离级别是可重复读。"));
        assertFalse(InterviewConversationPolicy.isSkip("我不知道这个版本，但可以从回滚日志说明原子性。"));
        assertTrue(InterviewConversationPolicy.isSkip("我说不上来了"));
        assertTrue(InterviewConversationPolicy.isSkip("这题不会，跳过"));
    }
    @Test void modelFailureReleasesQuestionLockAndProcessingMarkerWithoutScoring() {
        when(evaluation.evaluateAnswer(anyString(),anyString(),anyString(),anyString(),anyString(),any()))
            .thenThrow(new IllegalStateException("synthetic model failure"));
        var response=answer("我用回滚日志保障事务的原子性");
        assertFalse(response.getIsSuccess());
        verify(locks).release(any(RLock.class));
        verify(idempotency).clearProcessing("s","r");
        verify(cache,never()).addSessionScore(anyString(),anyInt());
        verify(flow,never()).advanceMainQuestion(anyString());
        verify(idempotency,never()).markSucceeded(anyString(),anyString(),any());
    }
}
