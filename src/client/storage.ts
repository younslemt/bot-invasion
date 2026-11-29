import type { Lang } from './strings.ts';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  reducedFx: boolean;
  colorblind: boolean;
  lang: Lang;
}

export interface Profile {
  name: string;
  xp: number;
  matches: number;
  wins: number;
  bestNetwork: number;
  totalCaptured: number;
  totalConverted: number;
}

const SETTINGS_KEY = 'botinvasion.settings.v1';
const PROFILE_KEY = 'botinvasion.profile.v1';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode, sandbox): keep in memory only */
  }
}

export function defaultLang(): Lang {
  try {
    return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  } catch {
    return 'fr';
  }
}

export function loadSettings(): Settings {
  return read<Settings>(SETTINGS_KEY, { sound: true, haptics: true, reducedFx: false, colorblind: false, lang: defaultLang() });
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
    totalConverted: 0,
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
