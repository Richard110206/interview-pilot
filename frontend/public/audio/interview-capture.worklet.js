/* Microphone remains live during playback. Browser capture applies echo cancellation. */
class InterviewCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0; this.sum = 0; this.count = 0;
    this.pcm = new Int16Array(1600); this.cursor = 0;
    this.voiced = 0; this.quiet = 0; this.speaking = false;
    this.port.onmessage = ({ data }) => {
      if (data === 'flush' && this.cursor) {
        const buffer = this.pcm.slice(0, this.cursor).buffer;
        this.port.postMessage({ type: 'pcm', buffer }, [buffer]); this.cursor = 0;
      }
    };
  }
  process(inputs) {
    const input = inputs[0]?.[0]; if (!input) return true;
    let energy = 0;
    for (const value of input) {
      energy += value * value;
      this.sum += value; this.count++; this.phase += 16000;
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        const sample = Math.max(-1, Math.min(1, this.sum / this.count));
        this.pcm[this.cursor++] = sample < 0 ? sample * 32768 : sample * 32767;
        this.sum = 0; this.count = 0;
        if (this.cursor === this.pcm.length) {
          const buffer = this.pcm.buffer;
          this.port.postMessage({ type: 'pcm', buffer }, [buffer]);
          this.pcm = new Int16Array(1600); this.cursor = 0;
        }
      }
    }
    const duration = input.length / sampleRate;
    if (Math.sqrt(energy / input.length) > 0.018) {
      this.voiced += duration; this.quiet = 0;
      if (!this.speaking && this.voiced > 0.18) {
        this.speaking = true; this.port.postMessage({ type: 'speech', active: true });
      }
    } else {
      this.quiet += duration;
      if (this.quiet > 0.12) this.voiced = 0;
      if (this.speaking && this.quiet > 0.5) {
        this.speaking = false; this.port.postMessage({ type: 'speech', active: false });
      }
    }
    return true;
  }
}
registerProcessor('interview-capture', InterviewCapture);
