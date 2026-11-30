/**
 * Pooled visual effects (world space): sparks, debris, shockwave rings,
 * scorch decals, muzzle flashes and floating texts. A global particle budget
 * scales with the adaptive quality level.
 */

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
  debris: boolean;
  rot: number;
  vr: number;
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

interface Decal {
  x: number;
  y: number;
  r: number;
  born: number;
}

interface Flash {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  color: string;
  life: number;
  size: number;
}

function pool<T extends { active: boolean }>(n: number, make: () => T): T[] {
  return Array.from({ length: n }, make);
}

export class Fx {
  private readonly particles = pool<Particle>(900, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, color: '#fff', debris: false, rot: 0, vr: 0 }));
  private readonly rings = pool<Ring>(80, () => ({ active: false, x: 0, y: 0, r0: 0, r1: 0, life: 0, max: 1, color: '#fff', width: 2 }));
  private readonly texts = pool<FloatText>(50, () => ({ active: false, x: 0, y: 0, text: '', color: '#fff', life: 0, max: 1, size: 14 }));
  private readonly flashes = pool<Flash>(120, () => ({ active: false, x: 0, y: 0, angle: 0, color: '#fff', life: 0, size: 1 }));
  readonly decals: Decal[] = [];
  private pi = 0;
  private fi = 0;
  /** 0..1 particle budget multiplier (adaptive quality). */
  budget = 1;
  reduced = false;
  shake = 0;
  time = 0;

  burst(x: number, y: number, color: string, count: number, speed: number, size = 2.2, life = 0.45): void {
    const n = Math.max(1, Math.round(count * this.budget * (this.reduced ? 0.35 : 1)));
    for (let i = 0; i < n; i++) this.spawn(x, y, color, speed, size, life, false);
  }

  debris(x: number, y: number, color: string, count: number): void {
    const n = Math.max(1, Math.round(count * this.budget * (this.reduced ? 0.4 : 1)));
    for (let i = 0; i < n; i++) this.spawn(x, y, color, 190, 3.6, 0.9, true);
  }

  private spawn(x: number, y: number, color: string, speed: number, size: number, life: number, debris: boolean): void {
    const p = this.particles[this.pi]!;
    this.pi = (this.pi + 1) % this.particles.length;
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = Math.cos(a) * s;
    p.vy = Math.sin(a) * s;
    p.life = p.max = life * (0.6 + Math.random() * 0.6);
    p.size = size * (0.6 + Math.random() * 0.8);
    p.color = color;
    p.debris = debris;
    p.rot = Math.random() * 6;
    p.vr = (Math.random() - 0.5) * 14;
  }

  ring(x: number, y: number, color: string, r0: number, r1: number, life = 0.45, width = 3): void {
    const r = this.rings.find((q) => !q.active) ?? this.rings[0]!;
    Object.assign(r, { active: true, x, y, r0, r1, life, max: life, color, width });
  }

  text(x: number, y: number, text: string, color: string, size = 16, life = 0.9): void {
    const t = this.texts.find((q) => !q.active) ?? this.texts[0]!;
    // Stack above recent labels nearby so quick successive rewards stay readable.
    for (let k = 0; k < 4; k++) {
      const clash = this.texts.some((q) => q.active && q !== t && Math.abs(q.x - x) < 140 && Math.abs(q.y - y) < size + 4 && q.life > q.max * 0.4);
      if (!clash) break;
      y -= size + 6;
    }
    Object.assign(t, { active: true, x, y, text, color, life, max: life, size });
  }

  flash(x: number, y: number, angle: number, color: string, size = 1): void {
    const f = this.flashes[this.fi]!;
    this.fi = (this.fi + 1) % this.flashes.length;
    Object.assign(f, { active: true, x, y, angle, color, life: 0.06, size });
  }

  decal(x: number, y: number, r: number): void {
    this.decals.push({ x, y, r, born: this.time });
    if (this.decals.length > 70) this.decals.shift();
  }

  addShake(v: number): void {
    if (!this.reduced) this.shake = Math.min(16, this.shake + v);
  }

  update(dt: number): void {
    this.time += dt;
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = p.debris ? 0.9 : 0.92;
      p.vx *= drag;
      p.vy *= drag;
      p.rot += p.vr * dt;
    }
    for (const r of this.rings) if (r.active && (r.life -= dt) <= 0) r.active = false;
    for (const f of this.flashes) if (f.active && (f.life -= dt) <= 0) f.active = false;
    for (const t of this.texts) {
      if (!t.active) continue;
      t.life -= dt;
      t.y -= 30 * dt;
      if (t.life <= 0) t.active = false;
    }
    this.shake = Math.max(0, this.shake - dt * 32);
  }

  drawDecals(ctx: CanvasRenderingContext2D): void {
    for (const d of this.decals) {
      const age = this.time - d.born;
      const a = Math.max(0, 0.55 - age * 0.012);
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(0,0,0,${a})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawWorld(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const p of this.particles) {
      if (!p.active || !p.debris) continue;
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.5);
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (!p.active || p.debris) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = f.color;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.beginPath();
      ctx.moveTo(0, -4 * f.size);
      ctx.lineTo(16 * f.size, 0);
      ctx.lineTo(0, 4 * f.size);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(2, 0, 5 * f.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
      ctx.font = `900 ${Math.round(t.size * pop)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5,8,20,0.85)';
      ctx.strokeText(t.text, sx, sy);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, sx, sy);
    }
    ctx.restore();
  }
}
