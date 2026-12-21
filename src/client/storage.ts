import { DEFAULT_SOLO_DIFFICULTY, isDifficulty } from '../ai/difficulty.ts';
import type { Difficulty } from '../shared/types.ts';
import type { Lang } from './strings.ts';
import { isPortal, portalLocale, portalStore } from './portal.ts';

export interface Settings {
  sound: boolean;
  volume: number;
  haptics: boolean;
  reducedFx: boolean;
  colorblind: boolean;
  swapSticks: boolean;
  fireThreshold: number;
  lang: Lang;
  /** Soft aim assist (on by default on touch screens). */
  aimAssist: boolean;
  /** Solo difficulty (RECRUIT for new players). */
  difficulty: Difficulty;
  /** Mobile controls size (0.8–1.3) and opacity (0.4–1). */
  controlScale: number;
  controlOpacity: number;
  /** Contextual onboarding: index of the next step; 7 = done or skipped. */
  onboardStep: number;
}

export interface Profile {
  name: string;
  xp: number;
  matches: number;
  wins: number;
  bestNetwork: number;
  totalCaptured: number;
  totalStolen: number;
  /** Chosen cosmetic army colour id (see unlocks.ts). */
  armyColor?: string;
  /** Chosen MEGA PULSE colour id. */
  megaColor?: string;
}

const SETTINGS_KEY = 'botinvasion.settings.v2';
const PROFILE_KEY = 'botinvasion.profile.v2';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = portalStore.get(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    portalStore.set(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode, sandbox): keep in memory only */
  }
}

function coarsePointer(): boolean {
  try {
    return matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

export function defaultLang(): Lang {
  // Portal builds: the platform's locale (CrazyGames system info), English otherwise.
  if (isPortal) return (portalLocale() ?? '').toLowerCase().startsWith('fr') ? 'fr' : 'en';
  try {
    return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  } catch {
    return 'fr';
  }
}

export function loadSettings(): Settings {
  const s = read<Settings>(SETTINGS_KEY, { sound: true, volume: 0.7, haptics: true, reducedFx: false, colorblind: false, swapSticks: false, fireThreshold: 0.35, lang: defaultLang(), aimAssist: coarsePointer(), difficulty: DEFAULT_SOLO_DIFFICULTY, onboardStep: 0, controlScale: 1, controlOpacity: 0.9 });
  s.controlScale = Math.min(1.3, Math.max(0.8, Number(s.controlScale) || 1));
  s.controlOpacity = Math.min(1, Math.max(0.4, Number(s.controlOpacity) || 0.9));
  if (!isDifficulty(s.difficulty)) s.difficulty = DEFAULT_SOLO_DIFFICULTY;
  if (!Number.isInteger(s.onboardStep) || s.onboardStep < 0) s.onboardStep = 0;
  return s;
}

export function saveSettings(s: Settings): void {
  write(SETTINGS_KEY, s);
}

export function loadProfile(): Profile {
  return read<Profile>(PROFILE_KEY, {
    name: 'Bot-' + Math.floor(1000 + Math.random() * 9000),
    xp: 0,
    matches: 0,
    wins: 0,
    bestNetwork: 0,
    totalCaptured: 0,
    totalStolen: 0,
  });
}

export function saveProfile(p: Profile): void {
  write(PROFILE_KEY, p);
}

export function levelFromXp(xp: number): { level: number; into: number; need: number } {
  let level = 1;
  let need = 100;
  let rest = xp;
  while (rest >= need) {
    rest -= need;
    level++;
    need = 100 + (level - 1) * 50;
  }
  return { level, into: rest, need };
}
