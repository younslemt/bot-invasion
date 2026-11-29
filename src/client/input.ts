import type { PlayerInput } from '../shared/types.ts';

/**
 * One-finger controls: a floating joystick appears wherever the finger lands.
 * Desktop: WASD / ZQSD / arrows, or hold the mouse button to move toward the
 * cursor. Space = Shield, Shift or E = Overclock. Abilities also have buttons.
 */
export class InputController {
  private keys = new Set<string>();
  private touchId: number | null = null;
  private originX = 0;
  private originY = 0;
  private vx = 0;
  private vy = 0;
  private mouseDown = false;
  private mouseX = 0;
  private mouseY = 0;
  shieldHeld = false;
  boostHeld = false;
  /** Latches keep very short taps from being lost between two simulation ticks. */
  private shieldLatch = false;
  private boostLatch = false;
  private readonly maxR = 60;
  private cleanup: (() => void)[] = [];

  constructor(
    private readonly surface: HTMLElement,
    private readonly stick: { base: HTMLElement; knob: HTMLElement },
    private readonly anchor: () => { x: number; y: number },
    private readonly onPause: () => void,
  ) {
    const on = <K extends keyof WindowEventMap>(target: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      target.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };

    on(window, 'keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
      if (k === 'escape' || k === 'p') this.onPause();
      if (!e.repeat && k === ' ') this.shieldLatch = true;
      if (!e.repeat && (k === 'shift' || k === 'e')) this.boostLatch = true;
      this.keys.add(k);
    });
    on(window, 'keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    on(window, 'blur', () => {
      this.keys.clear();
      this.mouseDown = false;
      this.release();
    });

    on(surface, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return;
        this.mouseDown = true;
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        return;
      }
      if (this.touchId !== null) return;
      e.preventDefault();
      this.touchId = e.pointerId;
      this.originX = e.clientX;
      this.originY = e.clientY;
      this.vx = this.vy = 0;
      this.showStick(e.clientX, e.clientY, 0, 0);
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    });
    on(surface, 'pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        return;
      }
      if (e.pointerId !== this.touchId) return;
      let dx = e.clientX - this.originX;
      let dy = e.clientY - this.originY;
      const d = Math.hypot(dx, dy);
      if (d > this.maxR) {
        // Drag the origin along so direction changes stay responsive.
        this.originX += (dx / d) * (d - this.maxR);
        this.originY += (dy / d) * (d - this.maxR);
        dx = e.clientX - this.originX;
        dy = e.clientY - this.originY;
      }
      const m = Math.min(1, Math.hypot(dx, dy) / this.maxR);
      const dead = 0.12;
      const a = Math.atan2(dy, dx);
      const mag = m < dead ? 0 : (m - dead) / (1 - dead);
      this.vx = Math.cos(a) * mag;
      this.vy = Math.sin(a) * mag;
      this.showStick(this.originX, this.originY, dx, dy);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') {
        this.mouseDown = false;
        return;
      }
      if (e.pointerId === this.touchId) this.release();
    };
    on(surface, 'pointerup', end);
    on(surface, 'pointercancel', end);
  }

  private showStick(x: number, y: number, dx: number, dy: number): void {
    const { base, knob } = this.stick;
    base.style.display = 'block';
    base.style.transform = `translate(${x - 60}px, ${y - 60}px)`;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private release(): void {
    this.touchId = null;
    this.vx = this.vy = 0;
    this.stick.base.style.display = 'none';
  }

  bindButton(el: HTMLElement, which: 'shield' | 'boost', onPress: () => void): void {
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (which === 'shield') {
        this.shieldHeld = true;
        this.shieldLatch = true;
      } else {
        this.boostHeld = true;
        this.boostLatch = true;
      }
      onPress();
    };
    const up = (e: PointerEvent): void => {
      e.stopPropagation();
      if (which === 'shield') this.shieldHeld = false;
      else this.boostHeld = false;
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', up);
    });
  }

  read(): PlayerInput {
    const k = this.keys;
    let kx = 0;
    let ky = 0;
    if (k.has('a') || k.has('q') || k.has('arrowleft')) kx -= 1;
    if (k.has('d') || k.has('arrowright')) kx += 1;
    if (k.has('w') || k.has('z') || k.has('arrowup')) ky -= 1;
    if (k.has('s') || k.has('arrowdown')) ky += 1;
    let mx = this.vx;
    let my = this.vy;
    if (kx !== 0 || ky !== 0) {
      const m = Math.hypot(kx, ky);
      mx = kx / m;
      my = ky / m;
    } else if (this.mouseDown) {
      const a = this.anchor();
      const dx = this.mouseX - a.x;
      const dy = this.mouseY - a.y;
      const d = Math.hypot(dx, dy);
      const mag = Math.min(1, Math.max(0, (d - 8) / 110));
      if (d > 0) {
        mx = (dx / d) * mag;
        my = (dy / d) * mag;
      }
    }
    const shield = this.shieldHeld || this.shieldLatch || k.has(' ');
    const overclock = this.boostHeld || this.boostLatch || k.has('shift') || k.has('e');
    this.shieldLatch = false;
    this.boostLatch = false;
    return { mx, my, shield, overclock };
  }

  destroy(): void {
    for (const c of this.cleanup) c();
    this.cleanup = [];
    this.release();
  }
}
