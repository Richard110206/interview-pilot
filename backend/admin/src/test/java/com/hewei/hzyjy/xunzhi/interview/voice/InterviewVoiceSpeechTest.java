package com.hewei.hzyjy.xunzhi.interview.voice;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hewei.hzyjy.xunzhi.interview.api.io.resp.InterviewAnswerRespDTO;
import com.hewei.hzyjy.xunzhi.interview.flow.session.InterviewSessionFacade;
import okhttp3.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.socket.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InterviewVoiceSpeechTest {
    @Test void sendsTheEntireLongQuestionAndRequestedSynthesisRate()throws Exception {
        var properties=mock(InterviewVoiceProperties.class);
        when(properties.getEndpoint()).thenReturn("wss://example.invalid/inference");when(properties.getApiKey()).thenReturn("test-placeholder");
        when(properties.getTtsModel()).thenReturn("cosyvoice-v3-flash");when(properties.getVoice()).thenReturn("longanyang");
        var interviews=mock(InterviewSessionFacade.class);var question=InterviewAnswerRespDTO.init();
        String full="请解释这段代码的事务边界与回滚条件。".repeat(180)+"这是完整结尾。";
        question.setQuestionContent(full);when(interviews.getCurrentQuestion("s",1L)).thenReturn(question);
        var mapper=new ObjectMapper();var handler=new InterviewVoiceHandler(properties,interviews,mapper);
        var http=mock(OkHttpClient.class);var asr=mock(okhttp3.WebSocket.class);var tts=mock(okhttp3.WebSocket.class);
        when(tts.send(anyString())).thenReturn(true);
        var listener=new AtomicReference<WebSocketListener>();var created=new CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        when(http.newWebSocket(any(),any())).thenAnswer(call->{if(calls.incrementAndGet()==1)return asr;listener.set(call.getArgument(1));created.countDown();return tts;});
        ReflectionTestUtils.setField(handler,"client",http);
        var browser=mock(WebSocketSession.class);when(browser.getId()).thenReturn("test-browser");when(browser.isOpen()).thenReturn(true);
        when(browser.getAttributes()).thenReturn(new HashMap<>(Map.of("voiceTicket",new InterviewVoiceTickets.Ticket("s",1L,Instant.now().plusSeconds(30)))));
        try {
            handler.afterConnectionEstablished(browser);
            handler.handleTextMessage(browser,new TextMessage("{\"type\":\"speak\",\"rate\":1.5}"));assertTrue(created.await(3,TimeUnit.SECONDS));
            listener.get().onOpen(tts,null);listener.get().onMessage(tts,"{\"header\":{\"event\":\"task-started\"}}");
            var messages=org.mockito.ArgumentCaptor.forClass(String.class);verify(tts,atLeast(3)).send(messages.capture());
            StringBuilder restored=new StringBuilder();boolean foundRate=false;
            for(String message:messages.getAllValues()){
                var event=mapper.readTree(message);String action=event.path("header").path("action").asText();
                if(action.equals("run-task")){assertEquals(1.5,event.path("payload").path("parameters").path("rate").asDouble());foundRate=true;}
                if(action.equals("continue-task"))restored.append(event.path("payload").path("input").path("text").asText());
            }
            assertTrue(foundRate);assertTrue(full.length()>2000);assertEquals(full,restored.toString());
        } finally {
            // Restore a real, idle client so shutdown does not dereference mock dispatcher/pool objects.
            ReflectionTestUtils.setField(handler,"client",new OkHttpClient());handler.shutdown();
        }
    }
}
