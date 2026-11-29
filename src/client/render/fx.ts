/** Pooled particles, shockwave rings and floating texts (world space). */

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}

interface Ring {
  active: boolean;
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  max: number;
  color: string;
  width: number;
}

interface FloatText {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  max: number;
  size: number;
}

function pool<T extends { active: boolean }>(n: number, make: () => T): T[] {
  return Array.from({ length: n }, make);
}

export class Fx {
  private readonly particles = pool<Particle>(700, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff' }));
  private readonly rings = pool<Ring>(60, () => ({ active: false, x: 0, y: 0, r0: 0, r1: 0, life: 0, max: 1, color: '#fff', width: 2 }));
  private readonly texts = pool<FloatText>(40, () => ({ active: false, x: 0, y: 0, text: '', color: '#fff', life: 0, max: 1, size: 14 }));
  private pi = 0;
  reduced = false;
  shake = 0;

  burst(x: number, y: number, color: string, count: number, speed: number, size = 2.2, life = 0.5): void {
    const n = this.reduced ? Math.ceil(count / 3) : count;
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.pi]!;
      this.pi = (this.pi + 1) % this.particles.length;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s;
      p.life = p.max = life * (0.6 + Math.random() * 0.6);
      p.size = size * (0.6 + Math.random() * 0.8);
      p.color = color;
    }
  }

  ring(x: number, y: number, color: string, r0: number, r1: number, life = 0.45, width = 3): void {
    const r = this.rings.find((q) => !q.active) ?? this.rings[0]!;
    Object.assign(r, { active: true, x, y, r0, r1, life, max: life, color, width });
  }

  text(x: number, y: number, text: string, color: string, size = 16, life = 0.9): void {
    const t = this.texts.find((q) => !q.active) ?? this.texts[0]!;
    Object.assign(t, { active: true, x, y, text, color, life, max: life, size });
  }

  addShake(v: number): void {
    if (!this.reduced) this.shake = Math.min(14, this.shake + v);
  }

  update(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }
    for (const r of this.rings) if (r.active && (r.life -= dt) <= 0) r.active = false;
    for (const t of this.texts) {
      if (!t.active) continue;
      t.life -= dt;
      t.y -= 28 * dt;
      if (t.life <= 0) t.active = false;
    }
    this.shake = Math.max(0, this.shake - dt * 30);
  }

  /** Draw world-space effects; ctx already has the camera transform. */
  drawWorld(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (!p.active) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      const k = 1 - r.life / r.max;
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.width * (1 - k * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - k, 3)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Floating texts are drawn in screen space for crispness. */
  drawTexts(ctx: CanvasRenderingContext2D, toScreen: (x: number, y: number) => [number, number]): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      if (!t.active) continue;
      const [sx, sy] = toScreen(t.x, t.y);
      const k = t.life / t.max;
      const pop = k > 0.8 ? 1 + (k - 0.8) * 2.5 : 1;
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.font = `800 ${Math.round(t.size * pop)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5,8,20,0.85)';
      ctx.strokeText(t.text, sx, sy);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, sx, sy);
    }
    ctx.restore();
  }
}
