package com.hewei.hzyjy.xunzhi.interview.flow.answer;

import java.util.Map;

/** Intent is independent of score: an incorrect technical answer is still an answer. */
public final class InterviewConversationPolicy {
    private InterviewConversationPolicy() { }
    private static String compact(String text) {
        return text == null ? "" : text.replaceAll("[\\s，。！？、,.!?]", "");
    }
    public static boolean isSkip(String answer) {
        return compact(answer).matches("(这[道个]?题)?(我)?(确实|真的|暂时|实在)?(不会|不太会|不知道|不清楚|答不上来|回答不上来|说不上来|想不起来)(了)?(可以|请)?(跳过|下一题|换[一道个]题)?[吧了]?"
                + "|(请|直接|我们)?(跳过|跳过这[道个]题|下一题|换一道题|换个问题)[吧了]?");
    }
    public static boolean isNoise(String answer) {
        return compact(answer).matches("(嗯|哦|啊|呃|额|唔|好|好的|对|是的)+");
    }
    public static boolean retain(String answer, Map<String, Object> evaluation) {
        if (isSkip(answer)) return false;
        return isNoise(answer) || "off_topic".equals(evaluation.get("relevance"))
                || "noise".equals(evaluation.get("relevance"));
    }
    public static String reaction(Map<String, Object> evaluation) {
        Object reply = evaluation.get("spoken_reaction");
        if (reply instanceof String text && !text.isBlank() && text.length() <= 160) return text.trim();
        return "好的，听到你的思路了。";
    }
}
