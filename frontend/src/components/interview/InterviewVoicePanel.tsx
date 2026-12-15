import { Mic, MicOff, Phone, PhoneOff, RotateCcw, Send } from "lucide-react";
import interviewerPortrait from "@/assets/technical-interviewer.webp";
import MathMarkdown from "@/components/chat/MathMarkdown";
import type { useRealtimeInterviewVoice } from "@/hooks/interview/useRealtimeInterviewVoice";

type Props = {
  voice: ReturnType<typeof useRealtimeInterviewVoice>;
  available: boolean;
  question: string | null;
  busy: boolean;
};
const labels = {
  off: "准备开始", connecting: "正在连接", listening: "正在听你回答",
  speaking: "面试官正在说话", thinking: "正在组织追问", paused: "麦克风已暂停",
};

export default function InterviewVoicePanel({ voice, available, question, busy }: Props) {
  return <section className="room-voice" aria-label="实时语音面试">
    <div className="room-voice-scene">
      <div className="room-interviewer-message">
        <header className="room-interviewer-meta">
          <h2>AI 技术面试官</h2>
          <p className="room-voice-status" role="status" aria-live="polite">{labels[voice.status]}</p>
        </header>
        <img
          className="room-interviewer-avatar"
          data-speaking={voice.status === "speaking"}
          src={interviewerPortrait}
          alt=""
          width={64}
          height={64}
        />
        <div className="room-interviewer-bubble room-voice-question">
          <MathMarkdown content={voice.caption || question || "面试问题准备完成后，即可开始语音交流。"} />
        </div>
      </div>
      <div className="room-voice-transcript" data-has-answer={Boolean(voice.transcript)}>
        <span>你的回答 · 实时字幕</span>
        <p>{voice.transcript || (voice.connected ? "直接开口即可。思考时可以稍作停顿。" : "连接后开启麦克风，面试官会先读出当前问题。")}</p>
      </div>
    {voice.error && <p className="room-voice-error" role="alert">{voice.error}</p>}
    {!available && <p className="room-voice-error">实时语音服务尚未就绪，请检查服务配置。</p>}
    </div>
    <div className="room-voice-controls">
      {!voice.connected ? <button type="button" className="room-voice-primary"
        disabled={!available || !question || voice.status === "connecting" || busy} onClick={() => void voice.start()}>
        <Phone size={18} aria-hidden="true" />{voice.status === "connecting" ? "连接中…" : "开始语音面试"}
      </button> : <>
        <button type="button" aria-pressed={voice.status === "paused"} onClick={voice.togglePause}>
          {voice.status === "paused" ? <MicOff size={18} /> : <Mic size={18} />}
          {voice.status === "paused" ? "恢复麦克风" : "暂停麦克风"}
        </button>
        <button type="button" onClick={voice.speak} disabled={busy || voice.status === "paused"}><RotateCcw size={18} />重听问题</button>
        <button type="button" onClick={() => void voice.submitTurn()} disabled={busy || !voice.transcript || voice.status === "paused"}><Send size={18} />回答完毕</button>
        <button type="button" className="room-voice-disconnect" onClick={voice.stop}><PhoneOff size={18} />断开语音</button>
      </>}
    </div>
    {voice.status === "connecting" && <button type="button" className="room-voice-cancel" onClick={voice.stop}>取消连接</button>}
    <div className="room-voice-settings">
    <label className="room-voice-pause-setting">语速
      <select aria-label="面试官语速" value={voice.rate} title="下一次提问或重听时生效" onChange={event => voice.setRate(Number(event.target.value))}>
        <option value={1}>1.0 倍</option><option value={1.2}>1.2 倍</option><option value={1.3}>1.3 倍</option><option value={1.5}>1.5 倍</option>
      </select>
    </label>
    <label className="room-voice-pause-setting">停顿等待
      <select aria-label="回答停顿等待时间" value={voice.silenceMs} onChange={event => voice.setSilenceMs(Number(event.target.value))}>
        <option value={1500}>较快 · 1.5 秒</option><option value={2200}>紧凑 · 2.2 秒</option><option value={3200}>自然 · 3.2 秒</option><option value={4000}>从容 · 4 秒</option>
      </select>
    </label>
    </div>
    <p className="room-voice-hint">说“再说一遍”可重听，“让我想想”可继续思考，“这题不会，跳过”可换题。建议佩戴耳机。</p>
  </section>;
}
