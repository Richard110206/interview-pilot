package com.hewei.hzyjy.xunzhi.interview.voice;

import com.hewei.hzyjy.xunzhi.common.convention.annotation.CurrentUser;
import com.hewei.hzyjy.xunzhi.common.convention.result.Result;
import com.hewei.hzyjy.xunzhi.common.convention.result.Results;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController
@RequiredArgsConstructor
public class InterviewVoiceController {
    private final InterviewVoiceTickets tickets;

    @PostMapping("/api/xunzhi/v1/interview/sessions/{sessionId}/voice-ticket")
    public Result<Map<String, Object>> ticket(@PathVariable String sessionId, @CurrentUser Long userId) {
        return Results.success(Map.of("ticket", tickets.issue(sessionId, userId), "expiresIn", 30));
    }
}
