import { useCallback, useEffect, useRef, useState } from "react";
import service, { getApiBaseUrl } from "@/lib/request";
import { VoiceTurn, voiceIntent, isPlaybackEcho, isBackchannel } from "@/lib/voiceTurn";

type Params = {
  sessionId: string | null;
  question: string | null;
  questionKey: string;
  busy: boolean;
  finished: boolean;
  submit: (text: string) => Promise<boolean | { requestId: string }>;
};
type Status = "off" | "connecting" | "listening" | "speaking" | "thinking" | "paused";
type Runtime = {
  epoch: number;
  ws?: WebSocket;
  context?: AudioContext;
  stream?: MediaStream;
  capture?: AudioWorkletNode;
  source?: MediaStreamAudioSourceNode;
  sources: Set<AudioBufferSourceNode>;
  generation: number;
  nextTime: number;
  speaking: boolean;
  speechActive: boolean;
  lastSpeech: number;
  timer?: ReturnType<typeof setTimeout>;
  playbackTimer?: ReturnType<typeof setTimeout>;
  connectTimer?: ReturnType<typeof setTimeout>;
  turn: VoiceTurn;
  paused: boolean;
  submitting: boolean;
  lastQuestion: string;
  pendingReply?: string;
  closed: boolean;
  interruptPending: boolean;
  spokenText: string;
  echoUntil: number;
};

export function useRealtimeInterviewVoice(params: Params) {
  const latest = useRef(params);
  useEffect(() => { latest.current = params; }, [params]);
  const runtime = useRef<Runtime | null>(null);
  const epoch = useRef(0);
  const savedDraft = useRef("");
  const [status, setStatus] = useState<Status>("off");
  const [error, setError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [caption, setCaption] = useState("");
  const [replyVersion, setReplyVersion] = useState(0);
  const [silenceMs, setSilenceMs] = useState(3200);
  const [rate, setRateState] = useState(() => {
    const stored = Number(localStorage.getItem("interview-voice-rate"));
    return [1, 1.2, 1.3, 1.5].includes(stored) ? stored : 1.2;
  });
  const rateRef = useRef(rate);
  const setRate = useCallback((value: number) => {
    if (![1, 1.2, 1.3, 1.5].includes(value)) return;
    rateRef.current = value; setRateState(value); localStorage.setItem("interview-voice-rate", String(value));
  }, []);
  const silence = useRef(silenceMs);
  useEffect(() => { silence.current = silenceMs; }, [silenceMs]);

  const clearPlayback = useCallback((r: Runtime) => {
    clearTimeout(r.playbackTimer);
    for (const source of r.sources) { try { source.stop(); } catch { /* already ended */ } }
    r.sources.clear(); r.nextTime = 0; r.speaking = false;
  }, []);

  const stop = useCallback(() => {
    epoch.current++;
    const r = runtime.current; runtime.current = null;
    if (r) {
      savedDraft.current = r.turn.displayText;
      r.closed = true;
      clearTimeout(r.timer); clearTimeout(r.connectTimer);
      clearPlayback(r);
      r.capture?.disconnect(); r.source?.disconnect();
      r.stream?.getTracks().forEach(track => track.stop());
      r.ws?.close(); void r.context?.close();
    }
    setStatus("off");
  }, [clearPlayback]);

  const interrupt = useCallback(() => {
    const r = runtime.current; if (!r || r.closed) return;
    clearPlayback(r); r.generation = -1; r.interruptPending = true;
    if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify({ type: "interrupt" }));
    setStatus(r.paused ? "paused" : "listening");
  }, [clearPlayback]);

  const speak = useCallback(() => {
    const r = runtime.current; if (!r || r.closed || r.paused || r.ws?.readyState !== WebSocket.OPEN) return;
    clearPlayback(r);
    r.ws.send(JSON.stringify({ type: "speak", rate: rateRef.current }));
  }, [clearPlayback]);

  const submitTurn = useCallback(async () => {
    const r = runtime.current;
    if (!r || r.closed || r.paused || r.submitting || latest.current.busy || latest.current.finished) return;
    const text = r.turn.take(); if (!text) return;
    if (isBackchannel(text)) { setTranscript(""); return; }
    const intent = voiceIntent(text);
    if (intent !== "answer") {
      clearTimeout(r.timer); setTranscript("");
      if (intent === "repeat") speak();
      else { interrupt(); setStatus("listening"); }
      return;
    }
    if (text.length > 5000) { r.turn.restore(text); setError("这段回答较长，请暂停后精简到 5000 字以内再重试。"); return; }
    clearTimeout(r.timer); interrupt(); r.submitting = true;
    setStatus("thinking"); setError(null); setTranscript("");
    try {
      const success = await latest.current.submit(text);
      if (runtime.current !== r || r.closed) return;
      if (!success) {
        r.turn.restore(text + r.turn.finalText);
        setTranscript(r.turn.displayText); r.paused = true;
        r.stream?.getAudioTracks().forEach(track => { track.enabled = false; });
        setError("回答提交失败，已保留识别内容。恢复麦克风后可重试提交。");
      } else if (typeof success === "object" && !latest.current.finished) {
        r.pendingReply = success.requestId; setReplyVersion(value => value + 1);
      }
    } catch {
      if (runtime.current !== r || r.closed) return;
      r.turn.restore(text + r.turn.finalText); setTranscript(r.turn.displayText); r.paused = true;
      r.stream?.getAudioTracks().forEach(track => { track.enabled = false; });
      setError("网络异常，已保留回答。恢复麦克风后可重试提交。");
    } finally {
      r.submitting = false;
      if (runtime.current === r && !r.closed) setStatus(r.paused ? "paused" : "listening");
    }
  }, [interrupt, speak]);

  const schedule = useCallback((r: Runtime) => {
    clearTimeout(r.timer);
    r.timer = setTimeout(() => {
      if (runtime.current !== r || r.closed || r.paused || r.submitting) return;
      if (r.speechActive || Date.now() - r.lastSpeech < silence.current) { schedule(r); return; }
      void submitTurn();
    }, Math.max(400, silence.current - (Date.now() - r.lastSpeech)));
  }, [submitTurn]);

  const start = useCallback(async () => {
    stop(); const attempt = epoch.current;
    setError(null); setStatus("connecting"); setTranscript(savedDraft.current); setCaption("");
    const r: Runtime = { epoch: attempt, sources: new Set(), generation: -1, nextTime: 0,
      speaking: false, speechActive: false, lastSpeech: Date.now(), turn: new VoiceTurn(),
      paused: false, submitting: false, lastQuestion: "", closed: false, interruptPending: false, spokenText: "", echoUntil: 0 };
    runtime.current = r;
    if (savedDraft.current) r.turn.restore(savedDraft.current);
    const active = () => runtime.current === r && !r.closed && epoch.current === attempt;
    const fail = (message: string) => {
      if (!active()) return;
      setError(message); stop();
    };
    try {
      if (!latest.current.sessionId || !latest.current.question) throw new Error("请先上传简历或导入项目，等待面试题准备完成。");
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) throw new Error("请使用支持麦克风的浏览器，通过 HTTPS 或本机地址访问。");
      // Resume within the button gesture to meet browser audio autoplay requirements.
      const context = new AudioContext({ sampleRate: 24000 }); r.context = context;
      await context.resume();
      if (!active()) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true,
        noiseSuppression: true, autoGainControl: true, channelCount: 1 }, video: false });
      if (!active()) { stream.getTracks().forEach(track => track.stop()); return; }
      r.stream = stream;
      stream.getAudioTracks()[0].onended = () => fail("麦克风已断开，请检查设备后重新连接。");
      await context.audioWorklet.addModule("/audio/interview-capture.worklet.js");
      if (!active()) return;
      const { ticket } = await service.post<{ ticket: string }>(`/xunzhi/v1/interview/sessions/${encodeURIComponent(latest.current.sessionId)}/voice-ticket`);
      if (!active()) return;
      const url = new URL(`${getApiBaseUrl()}/xunzhi/v1/interview/voice`, window.location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("ticket", ticket);
      const ws = new WebSocket(url); ws.binaryType = "arraybuffer"; r.ws = ws;
      r.connectTimer = setTimeout(() => fail("实时语音连接超时，请重试。"), 20000);
      ws.onerror = () => fail("实时语音连接失败，请检查网络后重试。");
      ws.onclose = () => fail("实时语音连接已断开，请重新连接。已提交的回答仍会保留。");
      ws.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        if (!active()) return;
        if (data instanceof ArrayBuffer) {
          const view = new DataView(data);
          if (data.byteLength < 6 || view.getUint32(0) !== r.generation || r.paused) return;
          const samples = Math.floor((data.byteLength - 4) / 2);
          const buffer = context.createBuffer(1, samples, 24000); const output = buffer.getChannelData(0);
          for (let i = 0; i < samples; i++) output[i] = view.getInt16(4 + i * 2, true) / 32768;
          const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination);
          const when = Math.max(context.currentTime + 0.03, r.nextTime);
          r.nextTime = when + buffer.duration; r.sources.add(source);
          source.onended = () => { r.sources.delete(source); source.disconnect(); };
          source.start(when); return;
        }
        const event = JSON.parse(data);
        if (event.type === "ready") {
          clearTimeout(r.connectTimer);
          r.capture = new AudioWorkletNode(context, "interview-capture");
          r.source = context.createMediaStreamSource(stream); r.source.connect(r.capture);
          const silent = context.createGain(); silent.gain.value = 0;
          r.capture.connect(silent); silent.connect(context.destination);
          r.capture.port.onmessage = ({ data: packet }) => {
            if (!active() || ws.readyState !== WebSocket.OPEN) return;
            if (packet.type === "pcm") {
              if (ws.bufferedAmount > 128 * 1024) { fail("网络上传拥塞，请重新连接。暂存回答请查看字幕。"); return; }
              // Keep silence flowing while paused so provider heartbeat stays alive.
              ws.send(r.paused ? new ArrayBuffer(packet.buffer.byteLength) : packet.buffer);
            } else if (packet.type === "speech" && !r.paused) {
              r.speechActive = packet.active; r.lastSpeech = Date.now();
              if (packet.active) {
                clearTimeout(r.timer);
                // Energy alone can be a keyboard click or playback leakage. ASR confirms an actual interruption.
              } else if (r.turn.finalText) schedule(r);
            }
          };
          setStatus("listening"); r.lastQuestion = latest.current.questionKey;
          ws.send(JSON.stringify({ type: "speak", rate: rateRef.current }));
        } else if (event.type === "interrupted") {
          r.interruptPending = false;
        } else if (event.type === "speech-start") {
          if (r.paused || r.interruptPending) { ws.send(JSON.stringify({ type: "interrupt" })); return; }
          clearPlayback(r); r.generation = event.generation; r.speaking = true;
          r.spokenText = event.text;
          setCaption(event.text); setStatus("speaking");
        } else if (event.type === "speech-end" && event.generation === r.generation) {
          r.playbackTimer = setTimeout(() => {
            if (!active()) return;
            r.speaking = false; r.echoUntil = Date.now() + 800; setStatus(r.paused ? "paused" : r.submitting ? "thinking" : "listening");
          }, Math.max(0, r.nextTime - context.currentTime) * 1000 + 80);
        } else if (event.type === "transcript" && !r.paused) {
          // Do not buffer ambient speech while the committed answer is being evaluated.
          if (r.submitting) return;
          if (isBackchannel(event.text)) return;
          if ((r.speaking || r.sources.size || Date.now() < r.echoUntil) && (isPlaybackEcho(event.text, r.spokenText) || isBackchannel(event.text))) return;
          if (r.speaking || r.sources.size) interrupt();
          r.turn.update(event.sentenceId, event.text, event.final);
          setTranscript(r.turn.displayText); clearTimeout(r.timer);
          if (event.final && !r.submitting) schedule(r);
        } else if (event.type === "error") {
          if (event.fatal) fail(event.message);
          else { clearPlayback(r); setError(event.message); setStatus(r.paused ? "paused" : "listening"); }
        }
      };
    } catch (e) {
      fail(e instanceof DOMException && e.name === "NotAllowedError" ? "麦克风访问被阻止，请在浏览器站点设置中允许后重试。"
        : e instanceof Error ? e.message : "语音启动失败，请重试。");
    }
  }, [stop, clearPlayback, interrupt, schedule]);

  const togglePause = useCallback(() => {
    const r = runtime.current; if (!r) return;
    const wasPaused = r.paused;
    interrupt(); r.paused = !wasPaused; r.speechActive = false; clearTimeout(r.timer);
    r.stream?.getAudioTracks().forEach(track => { track.enabled = !r.paused; });
    setStatus(r.paused ? "paused" : "listening");
  }, [interrupt]);

  useEffect(() => {
    const r = runtime.current;
    if (!r || status === "connecting" || status === "off" || r.paused || params.busy || r.submitting) return;
    if (r.pendingReply) {
      const replyRequestId = r.pendingReply; r.pendingReply = undefined;
      r.lastQuestion = params.questionKey;
      clearPlayback(r);
      r.ws?.send(JSON.stringify({ type: "speak", rate: rateRef.current, replyRequestId }));
    } else if (params.questionKey && params.questionKey !== r.lastQuestion) {
      r.lastQuestion = params.questionKey; speak();
    }
  }, [params.questionKey, params.busy, status, speak, clearPlayback, replyVersion]);

  useEffect(() => {
    if (params.finished && runtime.current) stop();
  }, [params.finished, stop]);
  useEffect(() => {
    savedDraft.current = "";
    return () => { stop(); savedDraft.current = ""; };
  }, [params.sessionId, stop]);

  return { status, error, transcript, caption, silenceMs, setSilenceMs, rate, setRate,
    start, stop, interrupt, speak, togglePause, submitTurn,
    connected: status !== "off" && status !== "connecting" };
}
