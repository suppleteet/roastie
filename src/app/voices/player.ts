// Decode ahead of time. Playing a row must never involve a fetch or an async decode.
export function prepareClip(buffer: AudioBuffer) {
  const samples = buffer.getChannelData(0);
  const first = samples.findIndex(s => Math.abs(s) > 0.012);
  if (first < 0) throw new Error("Silent sample");
  const offset = Math.max(0, first / buffer.sampleRate - 0.025);
  const duration = Math.min(2, buffer.duration - offset);
  const start = Math.floor(offset * buffer.sampleRate);
  const step = Math.floor(buffer.sampleRate * duration / 36);
  const peaks = Array.from({ length: 36 }, (_, i) => {
    let peak = 0;
    for (let j = start + i * step; j < start + (i + 1) * step; j += 4) {
      peak = Math.max(peak, Math.abs(samples[j]));
    }
    return Math.max(2, Math.round(27 * Math.sqrt(peak)));
  });
  return { buffer, offset, duration, peaks };
}
export type Clip = ReturnType<typeof prepareClip>;

export class Player {
  readonly context = new AudioContext({ latencyHint: "interactive", sampleRate: 24000 });
  private source?: AudioBufferSourceNode;

  stop() {
    if (this.source) {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = undefined;
    }
  }

  play(clip: Clip, done: () => void) {
    this.stop();
    const ctx = this.context;
    const source = ctx.createBufferSource();
    this.source = source;
    source.buffer = clip.buffer;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(1, now + Math.max(0, clip.duration - 0.018));
    gain.gain.linearRampToValueAtTime(0, now + clip.duration);
    source.connect(gain).connect(ctx.destination);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = undefined;
      done();
    };
    const started = ctx.resume();
    source.start(now, clip.offset, clip.duration);
    return started;
  }

  close() {
    this.stop();
    void this.context.close();
  }
}
