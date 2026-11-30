/**
 * Lightweight contextual onboarding: one short instruction at a time, shown
 * as a small pill at the top of the screen, advancing as soon as the player
 * has actually done the thing (no pop-ups, no pause). Skippable at any time.
 */
import type { World } from '../sim/world.ts';
import { t, type StringKey } from './strings.ts';

export const ONBOARD_STEPS = ['move', 'recruit', 'army', 'shoot', 'hack', 'capture', 'dominate'] as const;
export type OnboardStep = (typeof ONBOARD_STEPS)[number];

export interface OnboardInput {
  movedPx: number;
  shots: number;
}

/** Pure: has the player completed this step in the current match? */
export function stepDone(step: OnboardStep, w: World, playerId: number, inp: OnboardInput): boolean {
  const p = w.players[playerId]!;
  switch (step) {
    case 'move':
      return inp.movedPx > 160 || p.followerCount >= 1;
    case 'recruit':
      return p.followerCount >= 1;
    case 'army':
      return p.followerCount >= 5;
    case 'shoot':
      return inp.shots >= 3 || p.stats.destroyed >= 1;
    case 'hack':
      return p.stats.stolen >= 1;
    case 'capture':
      return p.stats.buildingsCaptured >= 1;
    case 'dominate':
      return w.getRanking().find((r) => r.playerId === playerId)?.rank === 1;
  }
}

/** Pure: next step index after the player's progress (several steps can complete at once). */
export function advance(from: number, w: World, playerId: number, inp: OnboardInput): number {
  let i = from;
  while (i < ONBOARD_STEPS.length && stepDone(ONBOARD_STEPS[i]!, w, playerId, inp)) i++;
  return i;
}

const touch = (): boolean => {
  try {
    return matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

export class OnboardingCoach {
  private readonly el: HTMLDivElement;
  private shownStep = -1;
  private finished = false;

  constructor(
    parent: HTMLElement,
    private step: number,
    private readonly onProgress: (step: number, done: boolean) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'coach';
    this.el.setAttribute('role', 'status');
    parent.append(this.el);
    this.el.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-skip]')) {
        e.stopPropagation();
        this.finish(true);
      }
    });
  }

  get active(): boolean {
    return !this.finished;
  }

  get current(): OnboardStep | null {
    return this.finished ? null : (ONBOARD_STEPS[this.step] ?? null);
  }

  update(w: World, playerId: number, inp: OnboardInput): void {
    this.el.classList.toggle('hidden', this.finished || w.phase !== 'playing');
    if (this.finished || w.phase !== 'playing') return;
    const next = advance(this.step, w, playerId, inp);
    if (next !== this.step) {
      this.step = next;
      this.el.classList.remove('pop');
      void this.el.offsetWidth;
      this.el.classList.add('pop');
      this.onProgress(this.step, false);
    }
    if (this.step >= ONBOARD_STEPS.length) {
      this.finish(false);
      return;
    }
    if (this.shownStep !== this.step) {
      this.shownStep = this.step;
      const s = ONBOARD_STEPS[this.step]!;
      const how = t(`ob_${s}_${touch() ? 'touch' : 'keys'}` as StringKey);
      this.el.innerHTML = `<span class="ob-n">${this.step + 1}/${ONBOARD_STEPS.length}</span><b>${t(`ob_${s}` as StringKey)}</b><span class="ob-how">${how}</span><button data-skip>${t('obSkip')}</button>`;
    }
  }

  private finish(skipped: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.el.classList.add('hidden');
    this.onProgress(skipped ? ONBOARD_STEPS.length : this.step, true);
  }

  dispose(): void {
    this.el.remove();
  }
}
