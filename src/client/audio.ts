/**
 * Procedural sound effects (WebAudio), no audio files. Each effect is a small
 * synth recipe; a per-sound throttle prevents machine-gun stacking. Replace
 * with sampled assets later through the same `play(name)` API.
 */
export type SfxName =
  | 'shoot'
  | 'shootHeavy'
  | 'shootEmp'
  | 'hit'
  | 'explosion'
  | 'recruit'
  | 'hackStart'
  | 'hackSuccess'
  | 'hackFail'
  | 'stolenFrom'
  | 'destroyed'
  | 'evolve'
  | 'regress'
  | 'shield'
  | 'dash'
  | 'capture'
  | 'event'
  | 'tick'
  | 'victory'
  | 'defeat'
  | 'denied'
  | 'click'
  | 'down'
  | 'kill'
  | 'go'
  | 'beep'
  | 'pickup'
  | 'mega'
  | 'megaReady';

const GAP: Partial<Record<SfxName, number>> = { shoot: 70, hit: 45, recruit: 40, explosion: 60, destroyed: 50 };

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled = true;
  private vol = 0.7;
  private combo = 0;
  private comboAt = 0;
  private last = new Map<SfxName, number>();

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol * 0.7;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  setVolume(v: number): void {
    this.vol = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.vol * 0.7;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0, Math.random() * 0.5, dur + 0.05);
  }

  play(name: SfxName, volume = 1): void {
    if (!this.enabled || !this.ctx) return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? 0) < (GAP[name] ?? 55)) return;
    this.last.set(name, now);
    const v = volume;
    switch (name) {
      case 'shoot':
        this.tone(980, 0.07, 'square', 0.03 * v, 420);
        this.noise(0.04, 0.03 * v, 4000, 'highpass');
        break;
      case 'shootHeavy':
        this.tone(160, 0.25, 'sawtooth', 0.07 * v, 60);
        this.noise(0.2, 0.09 * v, 900);
        break;
      case 'shootEmp':
        this.tone(300, 0.3, 'sine', 0.06 * v, 1400);
        break;
      case 'hit':
        this.noise(0.05, 0.05 * v, 2500, 'bandpass');
        break;
      case 'explosion':
        this.noise(0.45, 0.16 * v, 700);
        this.tone(120, 0.35, 'sine', 0.08 * v, 40);
        break;
      case 'recruit': {
        if (now - this.comboAt > 1200) this.combo = 0;
        this.combo = Math.min(this.combo + 1, 14);
        this.comboAt = now;
        const f = 560 * Math.pow(1.059, this.combo);
        this.tone(f, 0.06, 'square', 0.035 * v);
        this.tone(f * 1.5, 0.05, 'sine', 0.03 * v, undefined, 0.03);
        break;
      }
      case 'hackStart':
        this.tone(220, 0.25, 'sawtooth', 0.035 * v, 660);
        break;
      case 'hackSuccess':
        [660, 880, 1320].forEach((f, i) => this.tone(f, 0.09, 'square', 0.05 * v, undefined, i * 0.05));
        this.noise(0.25, 0.05 * v, 6000, 'highpass');
        break;
      case 'hackFail':
        this.tone(400, 0.18, 'square', 0.04 * v, 120);
        break;
      case 'stolenFrom':
        this.tone(500, 0.2, 'triangle', 0.07 * v, 160);
        break;
      case 'destroyed':
        this.noise(0.18, 0.08 * v, 1800);
        this.tone(260, 0.12, 'square', 0.03 * v, 80);
        break;
      case 'evolve':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.07 * v, undefined, i * 0.07));
        break;
      case 'regress':
        [523, 392, 262].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.05 * v, undefined, i * 0.08));
        break;
      case 'shield':
        this.tone(220, 0.3, 'sine', 0.08 * v, 660);
        this.noise(0.25, 0.03 * v, 2500);
        break;
      case 'dash':
        this.noise(0.18, 0.08 * v, 3000, 'bandpass');
        this.tone(180, 0.15, 'sawtooth', 0.04 * v, 500);
        break;
      case 'capture':
        [523, 784, 1047].forEach((f, i) => this.tone(f, 0.14, 'square', 0.05 * v, undefined, i * 0.08));
        break;
      case 'event':
        this.tone(880, 0.12, 'square', 0.05 * v);
        this.tone(660, 0.14, 'square', 0.05 * v, undefined, 0.16);
        this.tone(880, 0.12, 'square', 0.05 * v, undefined, 0.32);
        break;
      case 'tick':
        this.tone(1200, 0.05, 'square', 0.05 * v);
        break;
      case 'victory':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.08 * v, undefined, i * 0.12));
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.07 * v, undefined, i * 0.14));
        break;
      case 'denied':
        this.tone(140, 0.07, 'square', 0.05 * v);
        this.tone(110, 0.08, 'square', 0.05 * v, undefined, 0.08);
        break;
      case 'click':
        this.tone(700, 0.04, 'square', 0.03 * v);
        break;
      case 'down':
        this.noise(0.7, 0.18 * v, 800);
        this.tone(200, 0.6, 'sawtooth', 0.08 * v, 40);
        break;
      case 'kill':
        this.noise(0.3, 0.08 * v, 1500);
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, 'square', 0.05 * v, undefined, i * 0.07));
        break;
      case 'go':
        this.tone(880, 0.25, 'square', 0.07 * v);
        break;
      case 'beep':
        this.tone(440, 0.12, 'square', 0.06 * v);
        break;
      case 'pickup':
        [700, 1050, 1400].forEach((f, i) => this.tone(f, 0.08, 'sine', 0.06 * v, undefined, i * 0.05));
        break;
      case 'mega':
        this.noise(0.9, 0.22 * v, 900);
        this.tone(90, 0.8, 'sawtooth', 0.12 * v, 30);
        this.tone(440, 0.35, 'square', 0.05 * v, 1760);
        break;
      case 'megaReady':
        [523, 784, 1047, 1568].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.06 * v, undefined, i * 0.06));
        break;
    }
  }
}
