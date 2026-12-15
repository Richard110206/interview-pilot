package com.hewei.hzyjy.xunzhi.interview.voice;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hewei.hzyjy.xunzhi.interview.flow.session.InterviewSessionFacade;
import jakarta.annotation.PreDestroy;
import okhttp3.*;
import okio.ByteString;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicBoolean;

/** Independent full-duplex ASR and TTS streams, scoped to a single owned interview. */
@Component
public class InterviewVoiceHandler extends AbstractWebSocketHandler {
    @org.springframework.beans.factory.annotation.Autowired
    private com.hewei.hzyjy.xunzhi.interview.flow.answer.InterviewAnswerIdempotencyService answers;
    private final InterviewVoiceProperties properties;
    private final InterviewSessionFacade interviews;
    private final ObjectMapper json;
    private final OkHttpClient client = new OkHttpClient.Builder().readTimeout(0, TimeUnit.SECONDS)
            .connectTimeout(10, TimeUnit.SECONDS).pingInterval(20, TimeUnit.SECONDS).build();
    private final ConcurrentHashMap<String, Connection> connections = new ConcurrentHashMap<>();
    private final ScheduledExecutorService cleanup = Executors.newSingleThreadScheduledExecutor();
    private final ExecutorService questions = new ThreadPoolExecutor(2, 4, 60, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(32), new ThreadPoolExecutor.AbortPolicy());

    public InterviewVoiceHandler(InterviewVoiceProperties properties, InterviewSessionFacade interviews, ObjectMapper json) {
        this.properties = properties; this.interviews = interviews; this.json = json;
        cleanup.scheduleAtFixedRate(() -> connections.values().forEach(c -> {
            if (System.currentTimeMillis() - c.created > 30 * 60_000L
                    || System.currentTimeMillis() - c.lastAudio > 45_000L) c.close();
        }), 15, 15, TimeUnit.SECONDS);
    }

    @Override public synchronized void afterConnectionEstablished(WebSocketSession session) {
        var ticket = (InterviewVoiceTickets.Ticket) session.getAttributes().get("voiceTicket");
        if (ticket == null) { try { session.close(CloseStatus.POLICY_VIOLATION); } catch (IOException ignored) { } return; }
        connections.values().stream().filter(c -> c.ticket.userId().equals(ticket.userId())).forEach(Connection::close);
        session.setBinaryMessageSizeLimit(16384); session.setTextMessageSizeLimit(4096);
        var connection = new Connection(new ConcurrentWebSocketSessionDecorator(session, 5000, 512 * 1024), ticket);
        connections.put(session.getId(), connection);
        connection.startAsr();
    }

    @Override protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message) {
        var c = connections.get(session.getId());
        if (c != null && c.asrReady && !c.closed.get()) {
            c.lastAudio = System.currentTimeMillis();
            if (c.asr.queueSize() > 128 * 1024 || !c.asr.send(ByteString.of(message.getPayload()))) c.fail("语音上传拥塞，请重新连接");
        }
    }

    @Override protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        var c = connections.get(session.getId()); if (c == null) return;
        JsonNode command = json.readTree(message.getPayload());
        switch (command.path("type").asText()) {
            case "interrupt" -> c.interrupt();
            case "speak" -> {
                double rate = command.path("rate").asDouble(1.2);
                c.rate = Double.isFinite(rate) ? Math.max(1, Math.min(1.5, rate)) : 1.2;
                long generation = c.interrupt();
                try {
                    questions.execute(() -> {
                        try {
                            var question = interviews.getCurrentQuestion(c.ticket.sessionId(), c.ticket.userId());
                            String text = question.getNextQuestion();
                            if (text == null || text.isBlank()) text = question.getQuestionContent();
                            if (Boolean.TRUE.equals(question.getFinished())) text = "本次面试已结束，感谢你的参与。你可以查看报告，了解这次练习的表现。";
                            // Only speak responses actually produced for this owned session.
                            String requestId = command.path("replyRequestId").asText("");
                            var reply = answers == null ? null : answers.replay(c.ticket.sessionId(), requestId);
                            String currentNumber = question.getNextQuestionNumber() != null
                                    ? question.getNextQuestionNumber() : question.getQuestionNumber();
                            if (reply != null && Boolean.TRUE.equals(reply.getIsSuccess())
                                    && java.util.Objects.equals(reply.getNextQuestionNumber(), currentNumber)
                                    && reply.getSpokenReply() != null) text = reply.getSpokenReply() + "\n" + text;
                            if (text != null && !text.isBlank()) c.speak(text, generation);
                        } catch (RuntimeException e) { c.event(Map.of("type", "error", "message", "当前问题读取失败，请重试", "fatal", false)); }
                    });
                } catch (RejectedExecutionException e) { c.event(Map.of("type", "error", "message", "语音服务繁忙，请稍后重试", "fatal", false)); }
            }
            default -> { }
        }
    }

    @Override public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        var c = connections.remove(session.getId()); if (c != null) c.close();
    }
    @Override public void handleTransportError(WebSocketSession session, Throwable exception) {
        var c = connections.remove(session.getId()); if (c != null) c.close();
    }
    @PreDestroy public void shutdown() {
        connections.values().forEach(Connection::close); cleanup.shutdownNow(); questions.shutdownNow();
        client.dispatcher().executorService().shutdown(); client.connectionPool().evictAll();
    }

    private class Connection {
        final WebSocketSession browser;
        final InterviewVoiceTickets.Ticket ticket;
        final long created = System.currentTimeMillis();
        volatile long lastAudio = created;
        final AtomicLong generation = new AtomicLong();
        final AtomicBoolean closed = new AtomicBoolean();
        volatile boolean asrReady;
        volatile okhttp3.WebSocket asr;
        volatile okhttp3.WebSocket tts;
        volatile double rate = 1.2;
        final String asrTask = UUID.randomUUID().toString();

        Connection(WebSocketSession browser, InterviewVoiceTickets.Ticket ticket) { this.browser = browser; this.ticket = ticket; }
        Request request() { return new Request.Builder().url(properties.getEndpoint())
                .header("Authorization", "Bearer " + properties.getApiKey()).build(); }
        String encode(Object value) { try { return json.writeValueAsString(value); } catch (IOException e) { throw new IllegalStateException(e); } }
        void send(okhttp3.WebSocket ws, String taskId, String action, Object payload) {
            ws.send(encode(Map.of("header", Map.of("action", action, "task_id", taskId, "streaming", "duplex"), "payload", payload)));
        }
        void event(Map<String, Object> event) {
            try { if (browser.isOpen() && !closed.get()) browser.sendMessage(new TextMessage(encode(event))); }
            catch (Exception e) { close(); }
        }
        void fail(String message) { event(Map.of("type", "error", "message", message, "fatal", true)); close(); }
        void startAsr() {
            asr = client.newWebSocket(request(), new WebSocketListener() {
                @Override public void onOpen(okhttp3.WebSocket ws, Response response) {
                    if (closed.get()) { ws.cancel(); return; }
                    send(ws, asrTask, "run-task", Map.of("task_group", "audio", "task", "asr", "function", "recognition",
                            "model", properties.getAsrModel(), "input", Map.of(), "parameters", Map.of("format", "pcm",
                                    "sample_rate", 16000, "max_sentence_silence", 1000, "heartbeat", true)));
                }
                @Override public void onMessage(okhttp3.WebSocket ws, String text) {
                    try {
                        var data = json.readTree(text); String type = data.path("header").path("event").asText();
                        if (type.equals("task-started")) { asrReady = true; event(Map.of("type", "ready", "sampleRate", 24000)); }
                        else if (type.equals("result-generated")) {
                            var sentence = data.path("payload").path("output").path("sentence");
                            if (!sentence.path("heartbeat").asBoolean() && !sentence.path("text").asText().isBlank()) {
                                event(Map.of("type", "transcript", "text", sentence.path("text").asText(),
                                        "final", sentence.path("sentence_end").asBoolean(),
                                        "sentenceId", sentence.path("begin_time").asLong()));
                            }
                        } else if (type.equals("task-failed")) fail("实时识别失败，请检查百炼权限、额度或模型配置后重连");
                    } catch (IOException e) { fail("实时识别响应异常，请重连"); }
                }
                @Override public void onFailure(okhttp3.WebSocket ws, Throwable error, Response response) { if (!closed.get()) fail("实时识别连接失败，请检查网络和百炼配置"); }
                @Override public void onClosed(okhttp3.WebSocket ws, int code, String reason) { if (!closed.get()) fail("实时识别连接已断开，请重连"); }
            });
        }
        synchronized long interrupt() {
            long next = generation.incrementAndGet(); var old = tts; tts = null; if (old != null) old.cancel();
            event(Map.of("type", "interrupted", "generation", next)); return next;
        }
        synchronized void speak(String text, long expected) {
            if (closed.get() || generation.get() != expected) return;
            String task = UUID.randomUUID().toString();
            event(Map.of("type", "speech-start", "generation", expected, "text", text));
            tts = client.newWebSocket(request(), new WebSocketListener() {
                boolean active() { return !closed.get() && generation.get() == expected; }
                @Override public void onOpen(okhttp3.WebSocket ws, Response response) {
                    if (!active()) { ws.cancel(); return; }
                    send(ws, task, "run-task", Map.of("task_group", "audio", "task", "tts", "function", "SpeechSynthesizer",
                            "model", properties.getTtsModel(), "input", Map.of(), "parameters", Map.of("text_type", "PlainText",
                                    "voice", properties.getVoice(), "format", "pcm", "sample_rate", 24000, "rate", rate)));
                }
                @Override public void onMessage(okhttp3.WebSocket ws, String message) {
                    if (!active()) return;
                    try {
                        var data = json.readTree(message); String type = data.path("header").path("event").asText();
                        if (type.equals("task-started")) {
                            for (int offset = 0; offset < text.length(); offset += 10000)
                                send(ws, task, "continue-task", Map.of("input", Map.of("text", text.substring(offset, Math.min(offset + 10000, text.length())))));
                            send(ws, task, "finish-task", Map.of("input", Map.of()));
                        } else if (type.equals("task-finished")) {
                            event(Map.of("type", "speech-end", "generation", expected)); ws.close(1000, "complete");
                        } else if (type.equals("task-failed")) error();
                    } catch (IOException e) { error(); }
                }
                @Override public void onMessage(okhttp3.WebSocket ws, ByteString bytes) {
                    synchronized (Connection.this) {
                        if (!active()) return;
                        try {
                            // Tag every PCM frame so stale generations can never resume after interruption.
                            var frame = java.nio.ByteBuffer.allocate(4 + bytes.size()).putInt((int) expected).put(bytes.toByteArray());
                            frame.flip(); browser.sendMessage(new BinaryMessage(frame));
                        } catch (Exception e) { close(); }
                    }
                }
                void error() { if (active()) event(Map.of("type", "error", "message", "面试官语音生成失败，请点击重听或重新连接", "fatal", false)); }
                @Override public void onFailure(okhttp3.WebSocket ws, Throwable error, Response response) { error(); }
            });
        }
        void close() {
            if (!closed.compareAndSet(false, true)) return;
            generation.incrementAndGet(); asrReady = false;
            if (asr != null) asr.cancel(); if (tts != null) tts.cancel();
            connections.remove(browser.getId(), this);
            try { if (browser.isOpen()) browser.close(CloseStatus.NORMAL); } catch (IOException ignored) { }
        }
    }
}
