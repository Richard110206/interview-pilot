package com.hewei.hzyjy.xunzhi.interview.voice;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.*;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;
import java.util.Map;

@Configuration
@EnableWebSocket
@RequiredArgsConstructor
public class InterviewVoiceWebSocketConfig implements WebSocketConfigurer {
    private final InterviewVoiceHandler handler;
    private final InterviewVoiceTickets tickets;
    private final InterviewVoiceProperties properties;

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/api/xunzhi/v1/interview/voice")
                .setAllowedOrigins(properties.getAllowedOrigins().split(","))
                .addInterceptors(new HandshakeInterceptor() {
                    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
                        String token = UriComponentsBuilder.fromUri(request.getURI()).build()
                                .getQueryParams().getFirst("ticket");
                        try {
                            var ticket = tickets.consume(token);
                            if (ticket != null) { attributes.put("voiceTicket", ticket); return true; }
                        } catch (RuntimeException ignored) { /* refuse unauthorized upgrades */ }
                        response.setStatusCode(HttpStatus.UNAUTHORIZED);
                        return false;
                    }
                    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                               WebSocketHandler wsHandler, Exception exception) { }
                });
    }
}
