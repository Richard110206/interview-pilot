import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRealtimeInterviewVoice } from "./useRealtimeInterviewVoice";

const ticket = vi.fn();
vi.mock("@/lib/request", () => ({ default: { post: (...args: unknown[]) => ticket(...args) }, getApiBaseUrl: () => "/api" }));
let sockets: FakeSocket[];
let captures: FakeCapture[];
let track: { stop: ReturnType<typeof vi.fn>; enabled: boolean };
let stopped: ReturnType<typeof vi.fn>;
class FakeSocket {
  static OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  binaryType = "";
  onmessage?: (message: { data: string | ArrayBuffer }) => void;
  onclose?: () => void;
  onerror?: () => void;
  send = vi.fn(); close = vi.fn();
  constructor() { sockets.push(this); }
  emit(data: object) { this.onmessage?.({ data: JSON.stringify(data) }); }
}
class FakeCapture {
  port = { onmessage: null as null | ((event: { data: object }) => void) };
  connect = vi.fn(); disconnect = vi.fn();
  constructor() { captures.push(this); }
}
class FakeContext {
  currentTime = 0;
  destination = {};
  audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
  resume = vi.fn().mockResolvedValue(undefined); close = vi.fn().mockResolvedValue(undefined);
  createGain() { return { gain: { value: 1 }, connect: vi.fn() }; }
  createMediaStreamSource() { return { connect: vi.fn(), disconnect: vi.fn() }; }
  createBuffer(_channels: number, samples: number) { return { duration: samples / 24000, getChannelData: () => new Float32Array(samples) }; }
  createBufferSource() { return { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: stopped, buffer: null, onended: null }; }
}
const submit = vi.fn();
const params = () => ({ sessionId: "session-1", question: "介绍一下事务", questionKey: "Q1", busy: false, finished: false, submit });

describe("realtime voice lifecycle", () => {
  it("ignores acknowledgments and plays a server reply even when the question is retained", async () => {
    submit.mockResolvedValue({ requestId: "retained-1" });
    const { result, unmount } = renderHook(() => useRealtimeInterviewVoice(params()));
    await act(async () => { await result.current.start(); });
    act(() => sockets[0].emit({ type: "ready" }));
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 0, text: "嗯。", final: true }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(submit).not.toHaveBeenCalled();
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 1, text: "今天想吃面条。", final: true }));
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(submit).toHaveBeenCalledExactlyOnceWith("今天想吃面条。");
    expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: "speak", rate: result.current.rate, replyRequestId: "retained-1" }));
    unmount();
  });
  beforeEach(() => {
    vi.useFakeTimers(); sockets = []; captures = []; stopped = vi.fn();
    track = { stop: vi.fn(), enabled: true };
    ticket.mockReset().mockResolvedValue({ ticket: "single-use" }); submit.mockReset().mockResolvedValue(true);
    vi.stubGlobal("AudioContext", FakeContext); vi.stubGlobal("AudioWorkletNode", FakeCapture); vi.stubGlobal("WebSocket", FakeSocket);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] }) } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("releases a microphone that arrives after the user cancels connection", async () => {
    let resolveMic!: (stream: MediaStream) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise(resolve => { resolveMic = resolve; }));
    const { result, unmount } = renderHook(() => useRealtimeInterviewVoice(params()));
    let connecting!: Promise<void>;
    await act(async () => { connecting = result.current.start(); await Promise.resolve(); });
    act(() => result.current.stop());
    await act(async () => { resolveMic({ getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream); await connecting; });
    expect(track.stop).toHaveBeenCalled(); expect(ticket).not.toHaveBeenCalled(); expect(sockets).toHaveLength(0);
    unmount();
  });

  it("keeps capture active during speech and stops queued audio on interruption", async () => {
    const { result, unmount } = renderHook(() => useRealtimeInterviewVoice(params()));
    await act(async () => { await result.current.start(); });
    act(() => sockets[0].emit({ type: "ready" }));
    act(() => sockets[0].emit({ type: "speech-start", generation: 1, text: "问题" }));
    const frame = new ArrayBuffer(12); new DataView(frame).setUint32(0, 1);
    act(() => sockets[0].onmessage?.({ data: frame }));
    expect(result.current.status).toBe("speaking");
    act(() => captures[0].port.onmessage?.({ data: { type: "speech", active: true } }));
    expect(stopped).not.toHaveBeenCalled();
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 0, text: "等一下", final: false }));
    expect(stopped).toHaveBeenCalledTimes(1); expect(track.stop).not.toHaveBeenCalled();
    expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: "interrupt" }));
    // A delayed old start/frame must not resurrect canceled audio.
    act(() => sockets[0].emit({ type: "speech-start", generation: 1, text: "旧问题" }));
    act(() => sockets[0].onmessage?.({ data: frame }));
    expect(result.current.status).toBe("listening");
    unmount(); expect(track.stop).toHaveBeenCalled(); expect(sockets[0].close).toHaveBeenCalled();
  });

  it("ignores playback echo without cutting a long question or submitting it as an answer", async () => {
    const { result, unmount } = renderHook(() => useRealtimeInterviewVoice(params()));
    await act(async () => { await result.current.start(); });
    act(() => sockets[0].emit({ type: "ready" }));
    const question = "请详细说明你在项目中怎样管理数据库事务，以及失败之后怎样回滚。";
    act(() => sockets[0].emit({ type: "speech-start", generation: 2, text: question }));
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 0, text: "请详细说明你在项目中怎样管理数据库事务", final: true }));
    expect(result.current.status).toBe("speaking"); expect(result.current.caption).toBe(question);
    expect(result.current.transcript).toBe(""); expect(stopped).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); }); expect(submit).not.toHaveBeenCalled();
    unmount();
  });

  it("collects finalized speech and submits once after silence, retaining failed answers", async () => {
    submit.mockResolvedValue(false);
    const { result, unmount } = renderHook(() => useRealtimeInterviewVoice(params()));
    await act(async () => { await result.current.start(); });
    act(() => sockets[0].emit({ type: "ready" }));
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 0, text: "我使用事务", final: false }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(submit).not.toHaveBeenCalled();
    act(() => sockets[0].emit({ type: "transcript", sentenceId: 0, text: "我使用事务保证原子性。", final: true }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(submit).toHaveBeenCalledExactlyOnceWith("我使用事务保证原子性。");
    expect(result.current.transcript).toBe("我使用事务保证原子性。"); expect(result.current.status).toBe("paused");
    expect(track.enabled).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(submit).toHaveBeenCalledTimes(1); unmount();
  });
});
