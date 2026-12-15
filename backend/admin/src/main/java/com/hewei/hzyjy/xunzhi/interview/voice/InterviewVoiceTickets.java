package com.hewei.hzyjy.xunzhi.interview.voice;

import com.hewei.hzyjy.xunzhi.common.convention.exception.ClientException;
import com.hewei.hzyjy.xunzhi.interview.application.InterviewSessionOwnershipService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Short-lived, single-use credentials; the provider key never leaves Java. */
@Component
@RequiredArgsConstructor
public class InterviewVoiceTickets {
    private final InterviewSessionOwnershipService ownership;
    private final InterviewVoiceProperties properties;
    private final ConcurrentHashMap<String, Ticket> tickets = new ConcurrentHashMap<>();

    private void requireActive(String sessionId, Long userId) {
        var session = ownership.requireOwnedSession(sessionId, userId);
        if (session != null && ("FINISHED".equals(session.getStatus()) || "ABANDONED".equals(session.getStatus())))
            throw new ClientException("本次面试已经结束，请新建面试后开启语音");
    }

    public record Ticket(String sessionId, Long userId, Instant expiresAt) { }

    public synchronized String issue(String sessionId, Long userId) {
        requireActive(sessionId, userId);
        if (!properties.available()) throw new ClientException("实时语音尚未配置，请配置百炼语音服务后重试");
        Instant now = Instant.now();
        tickets.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now)
                || e.getValue().userId().equals(userId));
        if (tickets.size() >= 1000) throw new ClientException("语音服务繁忙，请稍后重试");
        String token = UUID.randomUUID().toString();
        tickets.put(token, new Ticket(sessionId, userId, now.plusSeconds(30)));
        return token;
    }

    public Ticket consume(String token) {
        Ticket ticket = token == null ? null : tickets.remove(token);
        if (ticket == null || !ticket.expiresAt().isAfter(Instant.now())) return null;
        requireActive(ticket.sessionId(), ticket.userId());
        return ticket;
    }
}
