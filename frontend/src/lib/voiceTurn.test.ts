import { describe, expect, it } from "vitest";
import { VoiceTurn, voiceIntent, isPlaybackEcho, isBackchannel } from "./voiceTurn";

describe("voice answer boundary", () => {
  it("distinguishes an echo or acknowledgment from a substantive interruption", () => {
    expect(isPlaybackEcho("说明事务边界", "请说明事务边界，以及失败时的回滚条件。")).toBe(true);
    expect(isPlaybackEcho("等一下，我补充一点", "请说明事务边界。")).toBe(false);
    expect(isBackchannel("嗯，好的。")).toBe(true);
    expect(isBackchannel("好的。")).toBe(true);
    expect(isBackchannel("好的，我补充一下。")).toBe(false);
  });
  it("handles repeat and thinking requests without grading them as answers", () => {
    expect(voiceIntent("请再说一遍。")).toBe("repeat");
    expect(voiceIntent("让我想一下")).toBe("wait");
    expect(voiceIntent("我会等待事务提交，再更新缓存。")).toBe("answer");
  });
  it("does not submit partial recognition and replaces changing hypotheses", () => {
    const turn = new VoiceTurn();
    turn.update(0, "我负责", false);
    turn.update(0, "我负责订单模块", false);
    expect(turn.displayText).toBe("我负责订单模块");
    expect(turn.take()).toBe("");
    turn.update(0, "我负责订单模块。", true);
    expect(turn.take()).toBe("我负责订单模块。");
    expect(turn.take()).toBe("");
  });
  it("deduplicates repeated finals and combines sentences before a turn ends", () => {
    const turn = new VoiceTurn();
    turn.update(0, "使用Redis。", true); turn.update(0, "使用Redis。", true);
    turn.update(2000, "处理缓存失效。", true);
    expect(turn.take()).toBe("使用Redis。处理缓存失效。");
  });
  it("restores a failed answer for retry without losing later speech", () => {
    const turn = new VoiceTurn();
    turn.restore("先查询数据库。"); turn.update(100, "再更新缓存。", true);
    expect(turn.take()).toBe("先查询数据库。再更新缓存。");
  });
});
