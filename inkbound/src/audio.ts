/**
 * Tiny procedural sound engine (WebAudio). Everything is synthesised, routed
 * through a soft compressor and a generated reverb for a lush, liquid feel.
 */
const SCALE = [0, 2, 4, 7, 9]; // major pentatonic
const ROOT = 293.66; // D4

function note(step: number) {
  const oct = Math.floor(step / SCALE.length);
  const deg = ((step % SCALE.length) + SCALE.length) % SCALE.length;
  return ROOT * Math.pow(2, oct + (SCALE[deg] ?? 0) / 12);
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private verb!: GainNode;
  private noiseBuf!: AudioBuffer;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private lastPadGain = 0;
  private lastPadFreq = 280;
  muted = false;

  /** `muted` comes from the save; main.ts persists changes. */
  constructor(muted = false) {
    this.muted = muted;
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(comp).connect(ctx.destination);

    this.dry = ctx.createGain();
    this.dry.connect(this.master);
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(2.6);
    this.verb = ctx.createGain();
    this.verb.gain.value = 0.55;
    this.verb.connect(conv).connect(this.master);

    // Warm, subtle adaptive ambient pad (silent until setMood activates it).
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 280;
    this.padFilter.Q.value = 0.7;
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0;
    this.padFilter.connect(this.padGain).connect(this.master);

    const padLo = ctx.createOscillator();
    padLo.type = 'triangle';
    padLo.frequency.value = note(-5); // D3
    padLo.detune.value = -4;
    padLo.connect(this.padFilter);
    padLo.start();

    const padHi = ctx.createOscillator();
    padHi.type = 'sine';
    padHi.frequency.value = note(-2); // A3
    padHi.detune.value = 4;
    padHi.connect(this.padFilter);
    padHi.start();

    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Smoothly adapts the ambient bed to gameplay state, fill progress, and freeze. */
  setMood(active: boolean, fillFraction: number, frozen: boolean) {
    if (!this.ctx || !this.padGain || !this.padFilter) return;
    const now = this.ctx.currentTime;
    const fill = Math.max(0, Math.min(1, Number.isFinite(fillFraction) ? fillFraction : 0));
    const targetGain = !active || this.muted || !this.ok() ? 0 : 0.025 + fill * 0.02;
    const targetFreq = frozen ? 200 : 280 + fill * 620;
    if (Math.abs(targetGain - this.lastPadGain) > 0.0005) {
      this.lastPadGain = targetGain;
      this.padGain.gain.setTargetAtTime(targetGain, now, 0.12);
    }
    if (Math.abs(targetFreq - this.lastPadFreq) > 3) {
      this.lastPadFreq = targetFreq;
      this.padFilter.frequency.setTargetAtTime(targetFreq, now, 0.15);
    }
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  private impulse(sec: number) {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  private ok() {
    return this.ctx && !this.muted && this.ctx.state === 'running';
  }

  private tone(
    freq: number,
    when: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; attack?: number; slide?: number; verb?: number; detune?: number; cutoff?: number } = {},
  ) {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * opts.slide), t0 + dur);
    if (opts.detune) o.detune.value = opts.detune;
    const g = ctx.createGain();
    const peak = opts.gain ?? 0.2;
    const att = opts.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = o;
    let f: BiquadFilterNode | null = null;
    if (opts.cutoff) {
      f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.cutoff;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.dry);
    const vs = ctx.createGain();
    vs.gain.value = opts.verb ?? 0.4;
    g.connect(vs).connect(this.verb);
    o.onended = () => {
      o.disconnect();
      f?.disconnect();
      g.disconnect();
      vs.disconnect();
    };
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  private noise(when: number, dur: number, gain: number, f0: number, f1: number, q = 1, type: BiquadFilterType = 'bandpass', verb = 0.3) {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ctx.createGain();
    const att = Math.min(0.01, dur * 0.3);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g);
    g.connect(this.dry);
    const vs = ctx.createGain();
    vs.gain.value = verb;
    g.connect(vs).connect(this.verb);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
      vs.disconnect();
    };
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.05);
  }

  shoot() {
    if (!this.ok()) return;
    this.tone(520, 0, 0.16, { type: 'triangle', gain: 0.16, slide: 0.45, verb: 0.2 });
    this.noise(0, 0.12, 0.12, 2400, 700, 1.4);
  }

  bounce(n: number) {
    if (!this.ok()) return;
    const f = note(6 + n * 2);
    this.tone(f, 0, 0.5, { gain: 0.16, verb: 0.6 });
    this.tone(f * 2.01, 0, 0.25, { gain: 0.05, verb: 0.6 });
    this.noise(0, 0.05, 0.06, 5000, 2500, 2);
    // springy wall: a short rising "boing"
    this.tone(170, 0, 0.28, { type: 'triangle', gain: 0.1, slide: 1.9, verb: 0.3 });
  }

  peg() {
    if (!this.ok()) return;
    const f = note(10 + ((Math.random() * 3) | 0));
    this.tone(f, 0, 0.35, { gain: 0.12, type: 'sine', verb: 0.7 });
    this.tone(f * 2.76, 0, 0.12, { gain: 0.04, verb: 0.5 });
  }

  /** The shot's head shoves a wisp: a soft, rubbery thock. */
  knock() {
    if (!this.ok()) return;
    this.tone(210, 0, 0.22, { gain: 0.2, slide: 0.45, verb: 0.25 });
    this.tone(note(9), 0, 0.3, { gain: 0.05, type: 'triangle', verb: 0.6 });
    this.noise(0, 0.08, 0.1, 1800, 500, 1.2);
  }

  private lastBumper = 0;
  /** Springy two-note boing. */
  bumper() {
    if (!this.ok() || this.ctx!.currentTime - this.lastBumper < 0.06) return;
    this.lastBumper = this.ctx!.currentTime;
    this.tone(330, 0, 0.3, { gain: 0.1, type: 'triangle', slide: 1.9, verb: 0.5 });
    this.tone(note(12), 0.03, 0.4, { gain: 0.07, verb: 0.8 });
  }

  capture(cells: number, reveal: number, pops: number, combo = 1) {
    if (!this.ok()) return;
    const size = Math.min(1, Math.sqrt(cells) / 110);
    const comboShift = Math.max(0, Math.min(combo - 1, 5));
    // deep liquid "whump"
    this.tone(120 + size * 30, 0, 0.6, { gain: 0.22 + size * 0.15, slide: 0.5, verb: 0.3 });
    this.noise(0, 0.5, 0.08 + size * 0.08, 900, 160, 0.8, 'lowpass');
    // shimmering arpeggio that follows the fill wave
    const notes = 3 + Math.round(size * 6);
    const span = Math.max(0.25, Math.min(reveal, 1.6));
    for (let i = 0; i < notes; i++) {
      const when = 0.04 + (i / notes) * span;
      const f = note(5 + i + (pops > 0 ? 2 : 0) + comboShift);
      this.tone(f, when, 0.7, { gain: 0.07, verb: 0.9, attack: 0.01 });
      this.tone(f * 2, when, 0.35, { gain: 0.025, verb: 0.9, attack: 0.01 });
    }
  }

  sealEmpty() {
    if (!this.ok()) return;
    this.tone(180, 0, 0.25, { gain: 0.15, slide: 0.6, verb: 0.3 });
  }

  breakTrail() {
    if (!this.ok()) return;
    this.noise(0, 0.6, 0.3, 3000, 200, 0.7);
    this.tone(220, 0, 0.5, { type: 'sawtooth', gain: 0.08, slide: 0.3, cutoff: 1200, verb: 0.3 });
    this.tone(70, 0, 0.5, { gain: 0.3, slide: 0.5, verb: 0.1 });
  }

  absorb() {
    if (!this.ok()) return;
    this.tone(note(12), 0.15, 0.4, { gain: 0.08, verb: 0.8 });
    this.tone(note(14), 0.22, 0.4, { gain: 0.06, verb: 0.8 });
  }

  wispPop(i: number, combo = 1) {
    if (!this.ok()) return;
    const step = i + Math.max(0, Math.min(combo - 1, 5)) * 2;
    const f = note(7 + step);
    this.tone(f, 0, 0.6, { gain: 0.12, verb: 0.9 });
    this.noise(0, 0.15, 0.08, 4000, 1500, 1.5);
  }

  levelClear() {
    if (!this.ok()) return;
    [0, 2, 4, 5, 7, 9, 10].forEach((s, i) => {
      this.tone(note(5 + s), i * 0.09, 1.1, { gain: 0.1, verb: 1, type: i % 2 ? 'sine' : 'triangle' });
    });
    this.tone(note(0) / 2, 0, 1.6, { gain: 0.16, verb: 0.5 });
  }

  gameOver() {
    if (!this.ok()) return;
    [7, 5, 3, 0].forEach((s, i) => this.tone(note(s), i * 0.22, 0.9, { gain: 0.1, verb: 1, type: 'triangle', slide: 0.98 }));
    this.tone(note(-5) / 2, 0.6, 1.8, { gain: 0.18, verb: 0.6 });
  }

  /** Ink snatches a power orb in flight: a bright two-note pluck. */
  pickup() {
    if (!this.ok()) return;
    this.tone(note(12), 0, 0.18, { type: 'triangle', gain: 0.12, verb: 0.5 });
    this.tone(note(16), 0.06, 0.3, { type: 'triangle', gain: 0.1, verb: 0.7 });
    this.noise(0, 0.04, 0.05, 9000, 4000, 2, 'highpass');
  }

  power(kind: string) {
    if (!this.ok()) return;
    if (kind === 'prism') {
      // shimmering crystalline chord
      [0, 2, 4, 7, 9].forEach((s, i) => {
        const f = note(10 + s);
        this.tone(f, i * 0.035, 0.75, { gain: 0.065, verb: 1, type: 'sine', detune: (i - 2) * 3 });
        this.tone(f * 2, i * 0.035 + 0.015, 0.45, { gain: 0.025, verb: 1, type: 'triangle' });
      });
      this.noise(0, 0.35, 0.04, 7000, 3500, 2.5, 'highpass');
      return;
    }
    if (kind === 'quickdry') {
      // crisp warm snap
      this.noise(0, 0.09, 0.13, 3600, 1100, 2.2, 'bandpass');
      this.tone(360, 0, 0.18, { type: 'triangle', gain: 0.14, slide: 1.55, cutoff: 2400, verb: 0.35 });
      [0, 3, 5].forEach((s, i) =>
        this.tone(note(8 + s), 0.02 + i * 0.03, 0.35, { type: 'triangle', gain: 0.07, cutoff: 2800, verb: 0.55 }),
      );
      return;
    }
    if (kind === 'blot') {
      // deep juicy plop
      this.tone(135, 0, 0.36, { type: 'sine', gain: 0.24, slide: 2.1, verb: 0.45 });
      this.tone(270, 0.04, 0.42, { type: 'triangle', gain: 0.11, slide: 0.52, cutoff: 1100, verb: 0.55 });
      this.noise(0, 0.22, 0.1, 1100, 260, 1.2, 'lowpass');
      this.tone(note(5), 0.06, 0.5, { gain: 0.07, verb: 0.75 });
      return;
    }
    if (kind === 'freeze') {
      // glassy downward sweep
      this.tone(1800, 0, 0.9, { gain: 0.07, slide: 0.35, verb: 1, type: 'triangle' });
      this.noise(0, 0.6, 0.06, 8000, 2500, 3, 'highpass');
    }
    [0, 2, 4, 7].forEach((s, i) => this.tone(note(10 + s), i * 0.05, 0.6, { gain: 0.07, verb: 0.9 }));
  }

  private lastSlide = 0;
  /** Soft filtered brush/slosh noise when the ink drop slides fast along the rail. */
  slide(speedNorm: number) {
    if (!this.ok() || this.ctx!.currentTime - this.lastSlide < 0.12) return;
    const s = Math.max(0, Math.min(1, Number.isFinite(speedNorm) ? speedNorm : 0));
    if (s < 0.05) return;
    this.lastSlide = this.ctx!.currentTime;
    this.noise(0, 0.09 + s * 0.05, 0.012 + s * 0.028, 700 + s * 1700, 420 + s * 950, 1.6, 'bandpass', 0.18);
  }

  /** Subtle bright harmonic sparkle when a bank/deflection bonus hits. */
  trick() {
    if (!this.ok()) return;
    const f0 = note(12);
    const f1 = note(15);
    this.tone(f0, 0, 0.24, { type: 'sine', gain: 0.075, verb: 0.85, attack: 0.004 });
    this.tone(f1, 0.045, 0.36, { type: 'triangle', gain: 0.06, verb: 0.95, attack: 0.004 });
    this.tone(f1 * 2, 0.06, 0.28, { type: 'sine', gain: 0.025, verb: 1, attack: 0.004 });
  }

  private lastBite = 0;
  bite() {
    if (!this.ok() || this.ctx!.currentTime - this.lastBite < 0.15) return;
    this.lastBite = this.ctx!.currentTime;
    this.noise(0, 0.12, 0.09, 1400, 500, 2);
    this.tone(160, 0, 0.12, { gain: 0.08, slide: 0.6, verb: 0.2 });
  }

  click() {
    if (!this.ok()) return;
    this.tone(note(9), 0, 0.12, { gain: 0.06, verb: 0.3 });
  }

  swap() {
    if (!this.ok()) return;
    this.tone(note(7), 0, 0.12, { gain: 0.07, verb: 0.4 });
    this.tone(note(9), 0.06, 0.14, { gain: 0.07, verb: 0.4 });
  }

  start() {
    if (!this.ok()) return;
    [0, 4, 7].forEach((s, i) => this.tone(note(5 + s), i * 0.07, 0.6, { gain: 0.09, verb: 0.9 }));
  }
}
