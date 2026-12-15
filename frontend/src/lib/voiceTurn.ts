export function voiceIntent(text: string): "repeat" | "wait" | "answer" {
  const normalized = text.replace(/[\s，。！？、,.!?]/g, "");
  if (/^(请|麻烦)?(再说一遍|再讲一遍|重复一下|重复一遍|重说一遍|我没听清|没听清楚?)$/.test(normalized)) return "repeat";
  if (/^(等一下|稍等一下|稍等|让我想一下|我想一想|让我想想)$/.test(normalized)) return "wait";
  return "answer";
}

export function isPlaybackEcho(text: string, spoken: string) {
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const recognized = normalize(text), question = normalize(spoken);
  return recognized.length >= 3 && question.length > 0 && (question.includes(recognized) || recognized.includes(question));
}

export function isBackchannel(text: string) {
  return /^(嗯|哦|啊|呃|额|唔|好|好的|对|对的|是的)+$/.test(text.replace(/[\s，。！？、,.!?]/g, ""));
}

/** Final ASR sentences accumulate into one answer; partials replace rather than append. */
export class VoiceTurn {
  private sentences = new Map<number, string>();
  partial = "";
  update(id: number, text: string, final: boolean) {
    if (final) { this.sentences.set(id, text); this.partial = ""; }
    else this.partial = text;
  }
  get finalText() { return [...this.sentences.values()].join(""); }
  get displayText() { return this.finalText + this.partial; }
  take() {
    // Never submit an unfinished recognition hypothesis.
    if (this.partial) return "";
    const text = this.finalText.trim(); this.sentences.clear(); return text;
  }
  restore(text: string) { this.sentences = new Map([[-1, text]]); this.partial = ""; }
  clear() { this.sentences.clear(); this.partial = ""; }
}
