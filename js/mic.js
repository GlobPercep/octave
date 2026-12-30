// The microphone: 16 kHz pieces for the recogniser, and loudness in one band per string for the strings.
const BAND_EDGES = [90, 170, 270, 410, 610, 900, 1330, 1980, 3000, 4800];
export const BANDS = BAND_EDGES.length - 1;

/** How loud a 16-bit piece is, 0 to 32767. */
export const loudness = (samples) => { let sum = 0; for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]; return Math.sqrt(sum / samples.length); };

/** Is there so much background sound that words will be misheard? levels: the last ten seconds or so, one per piece. */
export function tooNoisy(levels) {
  if (levels.length < 90) return false;
  const sorted = [...levels].sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.12)], loud = sorted[Math.floor(sorted.length * 0.9)];
  return loud > 500 && quiet > loud * 0.19;
}

export class Mic {
  /** onChunk(buffer, level), onLost(why): 'stopped' or 'silent' */
  constructor({ onChunk, onLost }) {
    this.onChunk = onChunk;
    this.onLost = onLost;
    this.levels = [];
    this.zeros = 0;
    this.muted = false;
    this.level = 0;
    this.bands = new Float32Array(BANDS);
  }

  /** Call from a tap: iOS only starts audio from one. */
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('No microphone access'), { kind: 'unsupported' });
    const run = (this.run = {});
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* Safari only */ }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ latencyHint: 'interactive' });
    ctx.resume().catch(() => {});
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      await ctx.audioWorklet.addModule(new URL('./pcm-worklet.js', import.meta.url));
      // Without a recent tap, iOS lets sound start only once the microphone is on, so ask again here.
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
      if (this.run !== run) throw Object.assign(new Error('Stopped'), { kind: 'cancelled' });
      if (ctx.state !== 'running') throw Object.assign(new Error('Sound did not start'), { kind: 'tap' });
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      throw error;
    }
    this.ctx = ctx;
    this.stream = stream;
    const source = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.7;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    const node = new AudioWorkletNode(ctx, 'pcm-worklet', { numberOfInputs: 1, numberOfOutputs: 1 });
    node.port.onmessage = ({ data }) => {
      if (this.run !== run) return;
      this.lastAt = performance.now();
      const level = loudness(new Int16Array(data));
      this.zeros = level === 0 ? this.zeros + 1 : 0;
      if (!this.muted) { this.levels.push(level); if (this.levels.length > 120) this.levels.shift(); }
      this.onChunk(this.muted ? new ArrayBuffer(data.byteLength) : data, this.muted ? 0 : level);
    };
    // Safari only runs a worklet that leads to the speakers, so send it there silently.
    const silent = ctx.createGain();
    silent.gain.value = 0;
    source.connect(this.analyser);
    source.connect(node).connect(silent).connect(ctx.destination);

    const lost = (why = 'stopped') => { if (this.run === run) this.onLost?.(why); };
    for (const t of stream.getAudioTracks()) {
      t.addEventListener('ended', () => lost());
      // After a phone call iOS can hand the microphone back without a word. Take it again.
      t.addEventListener('unmute', () => { if (ctx.state !== 'running') ctx.resume().catch(() => lost()); });
    }
    // And it can stop without telling anyone.
    this.lastAt = performance.now();
    this.watch = setInterval(() => {
      // iOS may hold the microphone while Octave reads aloud. That is not a fault.
      if (document.hidden || this.muted) { this.lastAt = performance.now(); this.zeros = 0; return; }
      if (performance.now() - this.lastAt > 3500) { this.lastAt = performance.now(); lost(); }
      else if (this.zeros > 70) { this.zeros = 0; lost('silent'); }
    }, 1000);
    ctx.addEventListener('statechange', () => {
      if (this.run === run && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(() => lost());
    });
  }

  /** True when sound is really flowing (iOS stops it when the app is in the background). */
  get alive() {
    return !!this.stream && this.ctx?.state === 'running' && this.stream.getAudioTracks().some((t) => t.readyState === 'live' && !t.muted);
  }

  /** Read once per drawn frame. */
  sample() {
    if (!this.analyser || this.muted) { this.level *= 0.85; this.bands.fill(0); return; }
    this.analyser.getByteFrequencyData(this.freq);
    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    let sum = 0;
    for (let b = 0; b < BANDS; b++) {
      const from = Math.max(1, Math.floor(BAND_EDGES[b] / hz));
      const to = Math.max(from + 1, Math.floor(BAND_EDGES[b + 1] / hz));
      let peak = 0;
      for (let i = from; i < to; i++) peak = Math.max(peak, this.freq[i]);
      const v = Math.max(0, (peak - 70) / 150);
      this.bands[b] = Math.min(1, v);
      sum += this.bands[b];
    }
    const now = Math.min(1, sum / 5);
    this.level += (now - this.level) * (now > this.level ? 0.5 : 0.12);
  }

  /** Background sound is drowning the voices. */
  get noisy() { return tooNoisy(this.levels); }

  stop() {
    this.run = null;
    clearInterval(this.watch);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = this.ctx = this.analyser = null;
    this.level = 0;
    this.bands.fill(0);
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* Safari only */ }
  }
}
