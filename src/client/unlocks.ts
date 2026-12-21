/**
 * Permanent progression rewards: cosmetic only (army colour, MEGA PULSE
 * colour, rank title). Unlocked by player level (XP earned in every match).
 * No currency, no purchase, no gameplay advantage.
 */
import { levelFromXp, type Profile } from './storage.ts';

export type UnlockKind = 'army' | 'mega' | 'title';
export interface Unlock {
  level: number;
  kind: UnlockKind;
  id: string;
  /** Colour (army / mega) or English title. */
  value: string;
  name: { fr: string; en: string };
}

/** Army colours are kept away from the AI slot colours (pink, orange, green, purple). */
export const UNLOCKS: Unlock[] = [
  { level: 1, kind: 'army', id: 'cyan', value: '#35E8FF', name: { fr: 'Cyan', en: 'Cyan' } },
  { level: 1, kind: 'mega', id: 'gold', value: '#FFC93C', name: { fr: 'Or', en: 'Gold' } },
  { level: 1, kind: 'title', id: 'rookie', value: 'Rookie', name: { fr: 'Recrue', en: 'Rookie' } },
  { level: 2, kind: 'army', id: 'chrome', value: '#F5F7FF', name: { fr: 'Chrome', en: 'Chrome' } },
  { level: 3, kind: 'mega', id: 'plasma', value: '#35E8FF', name: { fr: 'Plasma', en: 'Plasma' } },
  { level: 4, kind: 'title', id: 'sergeant', value: 'Sergeant', name: { fr: 'Sergent', en: 'Sergeant' } },
  { level: 5, kind: 'army', id: 'emerald', value: '#2DD4BF', name: { fr: 'Émeraude', en: 'Emerald' } },
  { level: 7, kind: 'mega', id: 'nova', value: '#FF4FD8', name: { fr: 'Nova', en: 'Nova' } },
  { level: 8, kind: 'title', id: 'lieutenant', value: 'Lieutenant', name: { fr: 'Lieutenant', en: 'Lieutenant' } },
  { level: 10, kind: 'army', id: 'crimson', value: '#FF3B5C', name: { fr: 'Cramoisi', en: 'Crimson' } },
  { level: 12, kind: 'title', id: 'captain', value: 'Captain', name: { fr: 'Capitaine', en: 'Captain' } },
  { level: 14, kind: 'mega', id: 'supernova', value: '#FFFFFF', name: { fr: 'Supernova', en: 'Supernova' } },
  { level: 15, kind: 'army', id: 'ice', value: '#8FB8FF', name: { fr: 'Glace', en: 'Ice' } },
  { level: 18, kind: 'title', id: 'major', value: 'Major', name: { fr: 'Commandant', en: 'Major' } },
  { level: 20, kind: 'army', id: 'gold', value: '#FFD84A', name: { fr: 'Or royal', en: 'Royal gold' } },
  { level: 25, kind: 'title', id: 'colonel', value: 'Colonel', name: { fr: 'Colonel', en: 'Colonel' } },
  { level: 30, kind: 'mega', id: 'void', value: '#A78BFA', name: { fr: 'Néant', en: 'Void' } },
  { level: 35, kind: 'title', id: 'general', value: 'General', name: { fr: 'Général', en: 'General' } },
  { level: 50, kind: 'title', id: 'legend', value: 'Legend', name: { fr: 'Légende', en: 'Legend' } },
];

export function playerLevel(p: Profile): number {
  return levelFromXp(p.xp).level;
}

export function unlocked(p: Profile, kind: UnlockKind): Unlock[] {
  const lv = playerLevel(p);
  return UNLOCKS.filter((u) => u.kind === kind && u.level <= lv);
}

/** Rewards gained when going from level `a` to level `b`. */
export function unlocksBetween(a: number, b: number): Unlock[] {
  return UNLOCKS.filter((u) => u.level > a && u.level <= b);
}

function pick(p: Profile, kind: 'army' | 'mega', id: string | undefined): Unlock {
  const list = unlocked(p, kind);
  return list.find((u) => u.id === id) ?? list[0]!;
}

export function armyColor(p: Profile): string {
  return pick(p, 'army', p.armyColor).value;
}

export function megaColor(p: Profile): string {
  return pick(p, 'mega', p.megaColor).value;
}

/** Highest title reached. */
export function rankTitle(p: Profile, lang: 'fr' | 'en'): string {
  const list = unlocked(p, 'title');
  return list[list.length - 1]!.name[lang];
}
