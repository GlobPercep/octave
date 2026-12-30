// The microphone: 16 kHz pieces for the recogniser, loudness and eight bands for the strings.
const BAND_EDGES = [90, 180, 300, 470, 720, 1100, 1700, 2700, 4800];

export class Mic {
  constructor({ onChunk, onLost }) {
    this.onChunk = onChunk;
    this.onLost = onLost;
    this.muted = false;
    this.level = 0;
    this.bands = new Float32Array(8);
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
      this.onChunk(this.muted ? new ArrayBuffer(data.byteLength) : data);
    };
    // Safari only runs a worklet that leads to the speakers, so send it there silently.
    const silent = ctx.createGain();
    silent.gain.value = 0;
    source.connect(this.analyser);
    source.connect(node).connect(silent).connect(ctx.destination);

    const lost = () => { if (this.run === run) this.onLost?.(); };
    stream.getAudioTracks().forEach((t) => t.addEventListener('ended', lost));
    ctx.addEventListener('statechange', () => {
      if (this.run === run && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(lost);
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
    for (let b = 0; b < 8; b++) {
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

  stop() {
    this.run = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = this.ctx = this.analyser = null;
    this.level = 0;
    this.bands.fill(0);
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* Safari only */ }
  }
}
