import type { PlayerInput } from '../shared/types.ts';

export interface InputSettings {
  /** Aim stick deflection (0..1) beyond which the weapon auto-fires. */
  fireThreshold: number;
  /** Swap sides: aim on the left, move on the right. */
  swapSticks: boolean;
}

interface Stick {
  id: number | null;
  ox: number;
  oy: number;
  x: number;
  y: number;
  mag: number;
  el: HTMLElement;
  knob: HTMLElement;
}

/**
 * Twin-stick controls.
 *  Touch: left half = floating movement stick (analog), right half = floating
 *  aim stick (auto-fire past a threshold). True multi-touch via pointer ids;
 *  ability buttons sit on top and never start a stick.
 *  Desktop: WASD/ZQSD (physical keys, layout-independent) or arrows to move,
 *  mouse to aim, left click to fire, right click / Q / F to hack,
 *  Space = shield, Shift = dash, Esc/P = pause.
 */
export class InputController {
  private codes = new Set<string>();
  private readonly left: Stick;
  private readonly right: Stick;
  private readonly maxR = 58;
  private mouseX = -1;
  private mouseY = -1;
  private mouseFire = false;
  private hackHeld = false;
  private shieldHeld = false;
  private dashHeld = false;
  private hackLatch = false;
  private shieldLatch = false;
  private dashLatch = false;
  private usedMouse = false;
  private cleanup: (() => void)[] = [];

  constructor(
    private readonly surface: HTMLElement,
    sticks: { left: HTMLElement; right: HTMLElement },
    private readonly anchor: () => { x: number; y: number },
    private readonly onPause: () => void,
    private settings: InputSettings,
  ) {
    const mk = (el: HTMLElement): Stick => ({ id: null, ox: 0, oy: 0, x: 0, y: 0, mag: 0, el, knob: el.firstElementChild as HTMLElement });
    this.left = mk(sticks.left);
    this.right = mk(sticks.right);
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };

    on(window, 'keydown', (e) => {
      const c = e.code;
      if (c === 'Space' || c.startsWith('Arrow')) e.preventDefault();
      if (c === 'Escape' || c === 'KeyP') this.onPause();
      if (!e.repeat) {
        if (c === 'Space') this.shieldLatch = true;
        if (c === 'ShiftLeft' || c === 'ShiftRight') this.dashLatch = true;
        if (c === 'KeyQ' || c === 'KeyF') this.hackLatch = true;
      }
      this.codes.add(c);
    });
    on(window, 'keyup', (e) => this.codes.delete(e.code));
    on(window, 'blur', () => {
      this.codes.clear();
      this.mouseFire = false;
      this.release(this.left);
      this.release(this.right);
    });

    on(surface, 'contextmenu', (e) => e.preventDefault());
    on(surface, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse') {
        this.usedMouse = true;
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        if (e.button === 0) this.mouseFire = true;
        if (e.button === 2) this.hackLatch = true;
        return;
      }
      e.preventDefault();
      const leftSide = e.clientX < window.innerWidth / 2;
      const moveSide = this.settings.swapSticks ? !leftSide : leftSide;
      const st = moveSide ? this.left : this.right;
      if (st.id !== null) return;
      st.id = e.pointerId;
      st.ox = e.clientX;
      st.oy = e.clientY;
      st.x = st.y = st.mag = 0;
      this.show(st, 0, 0);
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
        this.usedMouse = true;
        return;
      }
      const st = e.pointerId === this.left.id ? this.left : e.pointerId === this.right.id ? this.right : null;
      if (!st) return;
      let dx = e.clientX - st.ox;
      let dy = e.clientY - st.oy;
      const d = Math.hypot(dx, dy);
      if (d > this.maxR) {
        // Drag the base along so direction changes stay responsive.
        st.ox += (dx / d) * (d - this.maxR);
        st.oy += (dy / d) * (d - this.maxR);
        dx = e.clientX - st.ox;
        dy = e.clientY - st.oy;
      }
      const m = Math.min(1, Math.hypot(dx, dy) / this.maxR);
      const dead = 0.1;
      const a = Math.atan2(dy, dx);
      st.mag = m < dead ? 0 : (m - dead) / (1 - dead);
      st.x = Math.cos(a) * st.mag;
      st.y = Math.sin(a) * st.mag;
      this.show(st, dx, dy);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') {
        if (e.button === 0) this.mouseFire = false;
        return;
      }
      if (e.pointerId === this.left.id) this.release(this.left);
      if (e.pointerId === this.right.id) this.release(this.right);
    };
    on(surface, 'pointerup', end);
    on(surface, 'pointercancel', end);
  }

  setSettings(s: InputSettings): void {
    this.settings = s;
  }

  private show(st: Stick, dx: number, dy: number): void {
    st.el.style.display = 'block';
    st.el.style.transform = `translate(${st.ox - 60}px, ${st.oy - 60}px)`;
    st.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    st.el.classList.toggle('firing', st === this.right && st.mag >= this.settings.fireThreshold);
  }

  private release(st: Stick): void {
    st.id = null;
    st.x = st.y = st.mag = 0;
    st.el.style.display = 'none';
  }

  bindButton(el: HTMLElement, which: 'hack' | 'shield' | 'dash', onPress: () => void): void {
    const set = (v: boolean): void => {
      if (which === 'hack') this.hackHeld = v;
      else if (which === 'shield') this.shieldHeld = v;
      else this.dashHeld = v;
    };
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      set(true);
      if (which === 'hack') this.hackLatch = true;
      else if (which === 'shield') this.shieldLatch = true;
      else this.dashLatch = true;
      onPress();
    };
    const up = (e: PointerEvent): void => {
      e.stopPropagation();
      set(false);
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
    const k = this.codes;
    let kx = 0;
    let ky = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) kx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) kx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) ky -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) ky += 1;
    let mx = this.left.x;
    let my = this.left.y;
    if (kx || ky) {
      const m = Math.hypot(kx, ky);
      mx = kx / m;
      my = ky / m;
    }
    let ax = 0;
    let ay = 0;
    let fire = false;
    if (this.right.id !== null && this.right.mag > 0.05) {
      ax = this.right.x;
      ay = this.right.y;
      fire = this.right.mag >= this.settings.fireThreshold;
    } else if (this.usedMouse && this.mouseX >= 0) {
      const a = this.anchor();
      const dx = this.mouseX - a.x;
      const dy = this.mouseY - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        ax = dx / d;
        ay = dy / d;
      }
      fire = this.mouseFire;
    }
    const out: PlayerInput = {
      mx,
      my,
      ax,
      ay,
      fire,
      hack: this.hackHeld || this.hackLatch || k.has('KeyQ') || k.has('KeyF'),
      shield: this.shieldHeld || this.shieldLatch || k.has('Space'),
      dash: this.dashHeld || this.dashLatch || k.has('ShiftLeft') || k.has('ShiftRight'),
    };
    this.hackLatch = this.shieldLatch = this.dashLatch = false;
    return out;
  }

  destroy(): void {
    for (const c of this.cleanup) c();
    this.cleanup = [];
    this.release(this.left);
    this.release(this.right);
  }
}
