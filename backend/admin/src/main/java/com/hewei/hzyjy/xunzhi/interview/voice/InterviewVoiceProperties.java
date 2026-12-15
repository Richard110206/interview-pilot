package com.hewei.hzyjy.xunzhi.interview.voice;

import lombok.Getter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Getter
@Component
public class InterviewVoiceProperties {
    @Value("${XUNZHI_VOICE_ENABLED:true}") private boolean enabled;
    @Value("${DASHSCOPE_API_KEY:}") private String apiKey;
    @Value("${XUNZHI_VOICE_ENDPOINT:wss://dashscope.aliyuncs.com/api-ws/v1/inference}") private String endpoint;
    @Value("${XUNZHI_VOICE_ASR_MODEL:paraformer-realtime-v2}") private String asrModel;
    @Value("${XUNZHI_VOICE_TTS_MODEL:cosyvoice-v3-flash}") private String ttsModel;
    @Value("${XUNZHI_VOICE_TTS_VOICE:longanyang}") private String voice;
    @Value("${XUNZHI_VOICE_ALLOWED_ORIGINS:http://127.0.0.1:5173,http://localhost:5173}") private String allowedOrigins;

    public boolean available() { return enabled && apiKey != null && !apiKey.isBlank(); }
}
