import type { PlayerInput } from '../shared/types.ts';
import { portalDevice } from './portal.ts';

export interface InputSettings {
  /** Kept for compatibility (old aim stick threshold); the FIRE control fires on touch. */
  fireThreshold: number;
  /** Swap sides: fire on the left, move on the right. */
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

/** Drag distance (px) from where the thumb landed on FIRE before aiming becomes manual. */
const MANUAL_AIM_PX = 22;
/** A quick tap on FIRE still fires for at least this long (ms). */
const TAP_FIRE_MS = 160;

/**
 * Mobile controls (touch):
 *  - Movement side (left by default): floating analog stick, its own pointer.
 *  - Fire side (right): touching FIRE — or anywhere free on that side — fires
 *    at once. Holding without dragging lets the server aim at the best visible
 *    enemy in range (auto-aim). Dragging more than a few px from the touch
 *    point aims manually in that direction. Releasing stops firing.
 *  - HACK / SHIELD / DASH are buttons with their own pointers.
 *  Every control tracks its own pointer id, so moving, firing and abilities
 *  never interrupt each other. Cancel, capture loss, blur and page hide
 *  release everything (no stuck movement or fire).
 * Desktop (unchanged): WASD/ZQSD or arrows to move, mouse to aim, left click
 *  to fire, right click / Q / F to hack, Space = shield, Shift = dash, E / R = MEGA PULSE, Esc/P = pause.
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
  private megaHeld = false;
  private hackLatch = false;
  private shieldLatch = false;
  private dashLatch = false;
  private megaLatch = false;
  private usedMouse = false;
  private fireManual = false;
  private tapFireUntil = 0;
  private fireBtn: HTMLElement | null = null;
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
    const on = <K extends keyof WindowEventMap>(t: Window | Document | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };

    // Touch UI: any touch-capable device shows the FIRE button (touchscreen PCs, tablets with
    // a keyboard, in-app viewers…), and the first real touch switches it on in any case.
    const root = document.documentElement;
    // On CrazyGames the SDK's device type decides (platform rule); elsewhere, touch capability.
    const device = portalDevice();
    const touchCapable = device ? device !== 'desktop' : (navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window || matchMedia('(any-pointer: coarse)').matches;
    root.classList.toggle('touch-ui', touchCapable);
    on(window, 'pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') root.classList.add('touch-ui');
    }, { capture: true });
    on(window, 'touchstart', () => root.classList.add('touch-ui'), { capture: true, passive: true });

    on(window, 'keydown', (e) => {
      const c = e.code;
      if (c === 'Space' || c.startsWith('Arrow')) e.preventDefault();
      if (c === 'Escape' || c === 'KeyP') this.onPause();
      if (!e.repeat) {
        if (c === 'Space') this.shieldLatch = true;
        if (c === 'ShiftLeft' || c === 'ShiftRight') this.dashLatch = true;
        if (c === 'KeyQ' || c === 'KeyF') this.hackLatch = true;
        if (c === 'KeyE' || c === 'KeyR') this.megaLatch = true;
      }
      this.codes.add(c);
    });
    on(window, 'keyup', (e) => this.codes.delete(e.code));
    // Interruptions: never leave movement or fire stuck.
    on(window, 'blur', () => this.releaseAll());
    on(window, 'pagehide', () => this.releaseAll());
    on(document as unknown as Window, 'visibilitychange' as keyof WindowEventMap, () => {
      if (document.hidden) this.releaseAll();
    });
    // No page scroll / zoom while playing.
    on(document as unknown as Window, 'touchmove', (e) => e.preventDefault(), { passive: false });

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
      if (moveSide) this.startStick(this.left, e, surface);
      else this.startFire(e, surface);
    });
    on(surface, 'pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.mouseX = e.clientX;
        this.mouseY = e.clientY;
        this.usedMouse = true;
        return;
      }
      this.move(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') {
        if (e.button === 0) this.mouseFire = false;
        return;
      }
      this.endPointer(e.pointerId);
    };
    on(surface, 'pointerup', end);
    on(surface, 'pointercancel', end);
    on(surface, 'lostpointercapture', end);
    // A finger lifted over another element still ends its control.
    on(window, 'pointerup', end);
    on(window, 'pointercancel', end);
  }

  setSettings(s: InputSettings): void {
    this.settings = s;
  }

  /** True while the fire control is held (or a tap is still firing). */
  get firing(): boolean {
    return this.right.id !== null || performance.now() < this.tapFireUntil;
  }

  private startStick(st: Stick, e: PointerEvent, capture: HTMLElement): void {
    if (st.id !== null) return;
    st.id = e.pointerId;
    st.ox = e.clientX;
    st.oy = e.clientY;
    st.x = st.y = st.mag = 0;
    this.show(st, 0, 0);
    try {
      capture.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  private startFire(e: PointerEvent, capture: HTMLElement): void {
    if (this.right.id !== null) return;
    this.fireManual = false;
    this.tapFireUntil = performance.now() + TAP_FIRE_MS;
    this.startStick(this.right, e, capture);
    this.fireBtn?.classList.add('held');
  }

  private move(e: PointerEvent): void {
    const st = e.pointerId === this.left.id ? this.left : e.pointerId === this.right.id ? this.right : null;
    if (!st) return;
    let dx = e.clientX - st.ox;
    let dy = e.clientY - st.oy;
    const d = Math.hypot(dx, dy);
    if (st === this.right && !this.fireManual && d > MANUAL_AIM_PX) this.fireManual = true;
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
  }

  private endPointer(id: number): void {
    if (id === this.left.id) this.release(this.left);
    if (id === this.right.id) this.release(this.right);
  }

  private show(st: Stick, dx: number, dy: number): void {
    st.el.style.display = 'block';
    st.el.style.transform = `translate(${st.ox - 60}px, ${st.oy - 60}px)`;
    st.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    if (st === this.right) {
      st.el.classList.add('firing');
      st.el.classList.toggle('auto', !this.fireManual);
    }
  }

  private release(st: Stick): void {
    st.id = null;
    st.x = st.y = st.mag = 0;
    st.el.style.display = 'none';
    if (st === this.right) {
      this.fireManual = false;
      this.fireBtn?.classList.remove('held');
    }
  }

  private releaseAll(): void {
    this.codes.clear();
    this.mouseFire = false;
    this.hackHeld = this.shieldHeld = this.dashHeld = this.megaHeld = false;
    this.tapFireUntil = 0;
    this.release(this.left);
    this.release(this.right);
  }

  /** The big FIRE button: same behaviour as the fire side, anchored on the button. */
  bindFire(el: HTMLElement, onPress: () => void): void {
    this.fireBtn = el;
    const down = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      onPress();
      this.startFire(e, el);
    };
    const move = (e: PointerEvent): void => {
      if (e.pointerId === this.right.id) {
        e.stopPropagation();
        this.move(e);
      }
    };
    const up = (e: PointerEvent): void => {
      if (e.pointerId === this.right.id) {
        e.stopPropagation();
        this.release(this.right);
      }
    };
    const types: [string, EventListener][] = [
      ['pointerdown', down as EventListener],
      ['pointermove', move as EventListener],
      ['pointerup', up as EventListener],
      ['pointercancel', up as EventListener],
      ['lostpointercapture', up as EventListener],
    ];
    for (const [t, f] of types) el.addEventListener(t, f);
    this.cleanup.push(() => {
      for (const [t, f] of types) el.removeEventListener(t, f);
    });
  }

  bindButton(el: HTMLElement, which: 'hack' | 'shield' | 'dash' | 'mega', onPress: () => void): void {
    let pid: number | null = null;
    const set = (v: boolean): void => {
      if (which === 'hack') this.hackHeld = v;
      else if (which === 'shield') this.shieldHeld = v;
      else if (which === 'mega') this.megaHeld = v;
      else this.dashHeld = v;
    };
    const down = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (pid !== null) return;
      pid = e.pointerId;
      set(true);
      if (which === 'hack') this.hackLatch = true;
      else if (which === 'shield') this.shieldLatch = true;
      else if (which === 'mega') this.megaLatch = true;
      else this.dashLatch = true;
      onPress();
    };
    const up = (e: PointerEvent): void => {
      if (pid !== null && e.pointerId !== pid) return;
      e.stopPropagation();
      pid = null;
      set(false);
    };
    const types: [string, EventListener][] = [
      ['pointerdown', down as EventListener],
      ['pointerup', up as EventListener],
      ['pointercancel', up as EventListener],
      ['pointerleave', up as EventListener],
    ];
    for (const [t, f] of types) el.addEventListener(t, f);
    this.cleanup.push(() => {
      for (const [t, f] of types) el.removeEventListener(t, f);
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
    let autoAim = false;
    if (this.firing) {
      fire = true;
      if (this.right.id !== null && this.fireManual && this.right.mag > 0.05) {
        ax = this.right.x / this.right.mag;
        ay = this.right.y / this.right.mag;
      } else autoAim = true;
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
      mega: this.megaHeld || this.megaLatch || k.has('KeyE') || k.has('KeyR'),
      autoAim,
    };
    this.hackLatch = this.shieldLatch = this.dashLatch = this.megaLatch = false;
    return out;
  }

  destroy(): void {
    for (const c of this.cleanup) c();
    this.cleanup = [];
    this.release(this.left);
    this.release(this.right);
  }
}
