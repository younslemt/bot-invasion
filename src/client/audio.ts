/**
 * Procedural sound effects (WebAudio). No audio files: tiny, original, and
 * easy to replace with professional assets later through the same API.
 */
export type SfxName =
  | 'connect'
  | 'convert'
  | 'lost'
  | 'chain'
  | 'shield'
  | 'overclock'
  | 'denied'
  | 'crash'
  | 'crashDealt'
  | 'warn'
  | 'beep'
  | 'go'
  | 'end'
  | 'click'
  | 'defense';

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;
  private combo = 0;
  private comboAt = 0;
  private lastPlay = new Map<SfxName, number>();

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number): void {
    if (!this.ctx || !this.master) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  play(name: SfxName): void {
    if (!this.enabled || !this.ctx) return;
    const now = performance.now();
    const minGap = name === 'connect' ? 35 : 60;
    if (now - (this.lastPlay.get(name) ?? 0) < minGap) return;
    this.lastPlay.set(name, now);
    switch (name) {
      case 'connect': {
        if (now - this.comboAt > 1200) this.combo = 0;
        this.combo = Math.min(this.combo + 1, 16);
        this.comboAt = now;
        const f = 520 * Math.pow(1.059, this.combo);
        this.tone(f, 0.07, 'square', 0.05);
        this.tone(f * 1.5, 0.06, 'sine', 0.04, undefined, 0.03);
        break;
      }
      case 'convert':
        this.tone(320, 0.14, 'sawtooth', 0.06, 980);
        this.tone(980, 0.08, 'square', 0.035, undefined, 0.1);
        break;
      case 'lost':
        this.tone(300, 0.14, 'triangle', 0.07, 140);
        break;
      case 'chain':
        [660, 880, 1100, 1320].forEach((f, i) => this.tone(f, 0.08, 'square', 0.045, undefined, i * 0.05));
        break;
      case 'shield':
        this.tone(220, 0.3, 'sine', 0.09, 660);
        this.noise(0.25, 0.04, 2500);
        break;
      case 'overclock':
        this.tone(140, 0.32, 'sawtooth', 0.05, 520);
        break;
      case 'denied':
        this.tone(140, 0.07, 'square', 0.05);
        this.tone(110, 0.08, 'square', 0.05, undefined, 0.08);
        break;
      case 'defense':
        this.tone(880, 0.1, 'triangle', 0.06, 1320);
        break;
      case 'crash':
        this.noise(0.6, 0.18, 900);
        this.tone(160, 0.5, 'sawtooth', 0.08, 40);
        break;
      case 'crashDealt':
        this.noise(0.35, 0.08, 1500);
        [523, 659, 784].forEach((f, i) => this.tone(f, 0.12, 'square', 0.05, undefined, i * 0.07));
        break;
      case 'warn':
        this.tone(880, 0.12, 'square', 0.05);
        this.tone(660, 0.14, 'square', 0.05, undefined, 0.16);
        break;
      case 'beep':
        this.tone(440, 0.12, 'square', 0.06);
        break;
      case 'go':
        this.tone(880, 0.25, 'square', 0.07);
        break;
      case 'end':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.08, undefined, i * 0.11));
        break;
      case 'click':
        this.tone(700, 0.04, 'square', 0.035);
        break;
    }
  }
}
