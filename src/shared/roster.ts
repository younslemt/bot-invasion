import type { PersonalityKind } from '../shared/types.ts';

/** AI commanders that fill empty slots (also used by the local solo mode). */
export const AI_ROSTER: { name: string; personality: PersonalityKind }[] = [
  { name: 'RAZOR', personality: 'aggressive' },
  { name: 'MOGUL', personality: 'expansionist' },
  { name: 'GLITCH', personality: 'hacker' },
  { name: 'BASTION', personality: 'defender' },
  { name: 'VULTURE', personality: 'opportunist' },
  { name: 'NOVA', personality: 'aggressive' },
  { name: 'PIXEL', personality: 'expansionist' },
];
