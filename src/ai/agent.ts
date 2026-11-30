/**
 * AI Lab / AI Academy — agent design without machine learning.
 *
 * Players configure a structured AgentSpec (role, objectives, constraints,
 * tools, memory, planning, context) — directly or by writing a natural
 * language instruction that a deterministic keyword "prompt compiler"
 * translates (no LLM, no server, zero cost). The spec compiles into the
 * AgentBrain consumed by the existing utility AI, is evaluated headless
 * against reference bots, compared version to version, and coached.
 *
 * Fairness: custom agents only play in the agent arena (vs. reference bots
 * or other shared agents). They are never used in human matches.
 */
import { CONFIG } from '../shared/config.ts';
import type { PersonalityKind } from '../shared/types.ts';
import { defaultBrain, PERSONALITY_WEIGHTS, type AgentBrain, type Weights } from './commander-ai.ts';

export type RoleId = 'conqueror' | 'thief' | 'builder' | 'hunter' | 'guardian';
export const ROLES: readonly RoleId[] = ['conqueror', 'thief', 'builder', 'hunter', 'guardian'];
const ROLE_BASE: Record<RoleId, PersonalityKind> = { conqueror: 'expansionist', thief: 'hacker', builder: 'defender', hunter: 'aggressive', guardian: 'opportunist' };

export type ObjectiveId = 'recruit' | 'steal' | 'fight' | 'buildings' | 'events';
export const OBJECTIVES: readonly ObjectiveId[] = ['recruit', 'steal', 'fight', 'buildings', 'events'];
/** Priority budget: putting everything at maximum is not allowed (prioritising = choosing). */
export const OBJECTIVE_BUDGET = 8;
export type Concept = 'prompt' | 'role' | 'objectives' | 'constraints' | 'tools' | 'memory' | 'planning' | 'context' | 'evaluation' | 'feedback';
export const CONCEPTS: readonly Concept[] = ['prompt', 'role', 'objectives', 'constraints', 'tools', 'memory', 'planning', 'context', 'evaluation', 'feedback'];

export interface AgentSpec {
  v: 1;
  name: string;
  prompt: string;
  role: RoleId;
  /** 0 = ignore · 1 = low · 2 = normal · 3 = top priority */
  obj: Record<ObjectiveId, number>;
  rules: { retreatHp: number; fightRatio: number; energyReserve: number };
  tools: { hack: boolean; shield: boolean; dash: boolean; buildings: boolean };
  memory: { commitment: number; recallSec: number };
  planning: { horizon: number; finalPush: number };
  context: { perception: number };
}

export function defaultSpec(name = 'AGENT-1'): AgentSpec {
  return {
    v: 1,
    name,
    prompt: '',
    role: 'guardian',
    obj: { recruit: 2, steal: 2, fight: 1, buildings: 1, events: 2 },
    rules: { retreatHp: 30, fightRatio: 100, energyReserve: 4 },
    tools: { hack: true, shield: true, dash: true, buildings: true },
    memory: { commitment: 1, recallSec: 0 },
    planning: { horizon: 1, finalPush: 1 },
    context: { perception: 1 },
  };
}

const clampInt = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

/** Clamp/normalise any (possibly untrusted) spec, enforcing the priority budget. */
export function sanitizeSpec(raw: unknown): AgentSpec {
  const d = defaultSpec();
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const sub = (k: string): Record<string, unknown> => (typeof o[k] === 'object' && o[k] !== null ? (o[k] as Record<string, unknown>) : {});
  const obj = sub('obj');
  const rules = sub('rules');
  const tools = sub('tools');
  const memory = sub('memory');
  const planning = sub('planning');
  const context = sub('context');
  const spec: AgentSpec = {
    v: 1,
    name: (typeof o.name === 'string' ? o.name : d.name).replace(/[^\p{L}\p{N} _\-]/gu, '').trim().slice(0, 16) || d.name,
    prompt: (typeof o.prompt === 'string' ? o.prompt : '').replace(/[<>]/g, '').slice(0, 280),
    role: ROLES.includes(o.role as RoleId) ? (o.role as RoleId) : d.role,
    obj: Object.fromEntries(OBJECTIVES.map((k) => [k, clampInt(obj[k], 0, 3, d.obj[k])])) as Record<ObjectiveId, number>,
    rules: {
      retreatHp: clampInt(rules.retreatHp, 0, 60, d.rules.retreatHp),
      fightRatio: clampInt(rules.fightRatio, 70, 150, d.rules.fightRatio),
      energyReserve: clampInt(rules.energyReserve, 0, 60, d.rules.energyReserve),
    },
    tools: { hack: bool(tools.hack, true), shield: bool(tools.shield, true), dash: bool(tools.dash, true), buildings: bool(tools.buildings, true) },
    memory: { commitment: clampInt(memory.commitment, 0, 2, 1), recallSec: clampInt(memory.recallSec, 0, 10, 0) },
    planning: { horizon: clampInt(planning.horizon, 0, 2, 1), finalPush: clampInt(planning.finalPush, 0, 2, 1) },
    context: { perception: clampInt(context.perception, 0, 2, 1) },
  };
  enforceBudget(spec);
  return spec;
}

export function budgetUsed(spec: AgentSpec): number {
  return OBJECTIVES.reduce((s, k) => s + spec.obj[k], 0);
}

/** Lower the largest priorities until the budget is respected (deterministic order). */
export function enforceBudget(spec: AgentSpec, keep?: ObjectiveId): void {
  while (budgetUsed(spec) > OBJECTIVE_BUDGET) {
    let best: ObjectiveId | null = null;
    for (const k of OBJECTIVES) if (k !== keep && spec.obj[k] > 0 && (!best || spec.obj[k] > spec.obj[best])) best = k;
    if (!best) break;
    spec.obj[best]--;
  }
}

const OBJ_MULT = [0.25, 0.7, 1, 1.35];
const PERCEPTION = [0.7, 1, 1.35];
const THINK_COST = [0.85, 1, 1.3];
const HORIZON = [0.7, 1, 1.4];
const FINAL_PUSH = [1.0, 1.3, 1.7];
const COMMITMENT = [1.05, 1.25, 1.5];

/** Spec → brain consumed by the utility AI. */
export function compileSpec(spec: AgentSpec): AgentBrain {
  const base = PERSONALITY_WEIGHTS[ROLE_BASE[spec.role]];
  const m = (k: ObjectiveId): number => OBJ_MULT[spec.obj[k]]!;
  const weights: Weights = {
    recruit: base.recruit * m('recruit'),
    hack: base.hack * m('steal'),
    fight: base.fight * m('fight'),
    capture: base.capture * m('buildings'),
    defend: base.defend * m('buildings'),
    event: base.event * m('events'),
    caution: base.caution,
  };
  return {
    weights,
    fightRatioMin: spec.rules.fightRatio / 100,
    retreatHp: spec.rules.retreatHp / 100,
    energyReserve: spec.rules.energyReserve,
    tools: { ...spec.tools },
    perception: PERCEPTION[spec.context.perception]!,
    horizon: HORIZON[spec.planning.horizon]!,
    finalPush: FINAL_PUSH[spec.planning.finalPush]!,
    commitment: COMMITMENT[spec.memory.commitment]!,
    threatRecallSec: spec.memory.recallSec,
    thinkSec: CONFIG.ai.thinkIntervalSec * THINK_COST[spec.context.perception]!,
  };
}

export function rolePersonality(role: RoleId): PersonalityKind {
  return ROLE_BASE[role];
}

export function referenceBrain(k: PersonalityKind): AgentBrain {
  return defaultBrain(k);
}

// ------------------------------------------------------------------ prompt compiler

export type Warning = 'vague' | 'conflict' | 'tooMuch' | 'toolConflict' | 'budget';
export interface TraceLine {
  concept: Concept;
  phrase: string;
  /** Machine-readable effect, rendered by the UI (e.g. "obj.steal=3"). */
  effect: string;
}
export interface CompileResult {
  spec: AgentSpec;
  trace: TraceLine[];
  warnings: Warning[];
  intents: number;
}

const NEG = /(^|\s)(ne|n'|jamais|pas|évite|eviter|éviter|sans|never|don't|dont|do not|no|avoid|without|aucun)(\s|$)/i;
const PRIORITY = /(surtout|priorit|avant tout|d'abord|principalement|mainly|above all|first|focus|priority|always|toujours)/i;

const OBJ_RX: Record<ObjectiveId, RegExp> = {
  steal: /(vol|vole|pirat|hack|steal|hijack|convert)/i,
  recruit: /(recrut|neutre|grandi|grossi|recruit|grow|collect|army size)/i,
  fight: /(attaqu|combat|tue|élimin|elimin|agress|chass|attack|fight|kill|aggress|hunt)/i,
  buildings: /(bâtiment|batiment|usine|centrale|captur|building|factory|capture|tower|tour)/i,
  events: /(événement|evenement|bonus|largage|prime|doré|dore|event|drop|bounty|golden)/i,
};
const ROLE_RX: [RoleId, RegExp][] = [
  ['thief', /(voleur|thief|pirate)/i],
  ['hunter', /(chasseur|hunter|assassin|guerrier|warrior)/i],
  ['builder', /(bâtisseur|batisseur|builder|ingénieur|ingenieur|engineer)/i],
  ['conqueror', /(conquér|conquer|empire)/i],
  ['guardian', /(gardien|guardian|défenseur|defenseur|defender|protecteur)/i],
];
const CAUTION_RX = /(prudent|survi|sécur|secur|retrai|fuis|fuir|careful|surviv|safe|retreat|flee|cautious)/i;
const BOLD_RX = /(audacieux|risque|téméraire|bold|reckless|risky)/i;
const FINAL_RX = /(fin de partie|dernières|dernieres|finale?|end ?game|last (seconds|minute)|overload|surcharge)/i;
const MEMORY_RX = /(souviens|mémoire|memoire|rappel|retiens|remember|memory|recall)/i;
const LONG_RX = /(long terme|stratég|strateg|patient|loin|long[- ]term|far)/i;
const SHORT_RX = /(rapide|proche|immédiat|immediat|quick|nearby|greedy|fast)/i;
const WIDE_RX = /(toute la carte|vision|large|whole map|wide|everything)/i;
const NARROW_RX = /(concentr|focus|local|ignore le reste|tunnel)/i;
const TOOL_RX: [keyof AgentSpec['tools'], RegExp][] = [
  ['shield', /(bouclier|shield)/i],
  ['dash', /(dash|sprint)/i],
  ['hack', /(piratage|hacking|hack)/i],
  ['buildings', /(bâtiments|batiments|buildings)/i],
];

function clauses(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[.;!?\n,]+|\s(?:et|and|mais|but|puis|then)\s/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Deterministic natural-language → structured spec translation (FR + EN). */
export function compilePrompt(text: string, start: AgentSpec): CompileResult {
  const spec = sanitizeSpec({ ...start, prompt: text, obj: { recruit: 1, steal: 1, fight: 1, buildings: 1, events: 1 } });
  const trace: TraceLine[] = [];
  const warnings: Warning[] = [];
  let intents = 0;
  let caution = false;
  let priorities = 0;
  let keep: ObjectiveId | undefined;
  for (const c of clauses(text)) {
    const neg = NEG.test(c);
    const pri = PRIORITY.test(c);
    for (const [role, rx] of ROLE_RX) {
      if (rx.test(c) && /(tu es|you are|sois|be a|be an|joue|play as|rôle|role)/i.test(c)) {
        spec.role = role;
        trace.push({ concept: 'role', phrase: c, effect: `role=${role}` });
        intents++;
        break;
      }
    }
    let toolHit = false;
    if (/(sans|without|no |n'utilise|ne pas utiliser|never use|don't use|jamais)/i.test(c)) {
      for (const [tool, rx] of TOOL_RX) {
        if (rx.test(c) && !OBJ_RX.steal.test(c.replace(rx, ''))) {
          spec.tools[tool] = false;
          trace.push({ concept: 'tools', phrase: c, effect: `tools.${tool}=off` });
          intents++;
          toolHit = true;
        }
      }
    }
    if (!toolHit) {
      for (const k of OBJECTIVES) {
        if (!OBJ_RX[k].test(c)) continue;
        const v = neg ? 0 : pri ? 3 : 2;
        spec.obj[k] = v;
        if (v === 3) {
          priorities++;
          keep = k;
        }
        trace.push({ concept: 'objectives', phrase: c, effect: `obj.${k}=${v}` });
        intents++;
      }
    }
    if (CAUTION_RX.test(c) && !neg) {
      caution = true;
      spec.rules.retreatHp = 45;
      spec.rules.fightRatio = 125;
      trace.push({ concept: 'constraints', phrase: c, effect: 'rules.retreatHp=45 rules.fightRatio=125' });
      intents++;
    } else if (BOLD_RX.test(c) && !neg) {
      spec.rules.retreatHp = 15;
      spec.rules.fightRatio = 85;
      trace.push({ concept: 'constraints', phrase: c, effect: 'rules.retreatHp=15 rules.fightRatio=85' });
      intents++;
    }
    if (/(énergie|energie|energy)/i.test(c) && /(garde|réserve|reserve|keep|save)/i.test(c)) {
      spec.rules.energyReserve = 30;
      trace.push({ concept: 'constraints', phrase: c, effect: 'rules.energyReserve=30' });
      intents++;
    }
    if (FINAL_RX.test(c)) {
      spec.planning.finalPush = neg ? 0 : 2;
      trace.push({ concept: 'planning', phrase: c, effect: `planning.finalPush=${spec.planning.finalPush}` });
      intents++;
    }
    if (LONG_RX.test(c)) {
      spec.planning.horizon = 2;
      trace.push({ concept: 'planning', phrase: c, effect: 'planning.horizon=2' });
      intents++;
    } else if (SHORT_RX.test(c)) {
      spec.planning.horizon = 0;
      trace.push({ concept: 'planning', phrase: c, effect: 'planning.horizon=0' });
      intents++;
    }
    if (MEMORY_RX.test(c)) {
      spec.memory.recallSec = 6;
      spec.memory.commitment = 2;
      trace.push({ concept: 'memory', phrase: c, effect: 'memory.recallSec=6 memory.commitment=2' });
      intents++;
    }
    if (WIDE_RX.test(c)) {
      spec.context.perception = 2;
      trace.push({ concept: 'context', phrase: c, effect: 'context.perception=2' });
      intents++;
    } else if (NARROW_RX.test(c) && !OBJECTIVES.some((k) => OBJ_RX[k].test(c))) {
      spec.context.perception = 0;
      trace.push({ concept: 'context', phrase: c, effect: 'context.perception=0' });
      intents++;
    }
  }
  if (intents === 0) warnings.push('vague');
  if (caution && spec.obj.fight >= 2) warnings.push('conflict');
  const mentioned = OBJECTIVES.filter((k) => spec.obj[k] >= 2).length;
  if (mentioned >= 4 && priorities === 0) warnings.push('tooMuch');
  if (spec.obj.steal >= 2 && !spec.tools.hack) warnings.push('toolConflict');
  if (spec.obj.buildings >= 2 && !spec.tools.buildings) warnings.push('toolConflict');
  if (budgetUsed(spec) > OBJECTIVE_BUDGET) {
    warnings.push('budget');
    enforceBudget(spec, keep);
  }
  return { spec, trace, warnings, intents };
}

// ------------------------------------------------------------------ evaluation results & coaching

export interface EvalResult {
  matches: number;
  avgRank: number;
  winRate: number;
  avgArmy: number;
  avgStolen: number;
  avgBuildings: number;
  avgDeaths: number;
  avgKills: number;
  avgEvents: number;
  /** Robots gained during the final assault. */
  finalGain: number;
  score: number;
}

export function scoreOf(r: Omit<EvalResult, 'score'>): number {
  return Math.round((5 - r.avgRank) * 100 + r.winRate * 150 + r.avgArmy * 2 + r.avgStolen * 2 + r.avgBuildings * 8 - r.avgDeaths * 15);
}

export interface Tip {
  concept: Concept;
  key: string;
  /** Severity 0..1 for ordering. */
  weight: number;
}

/** Rule-based coach: diagnoses the spec + measured behaviour (no LLM). */
export function coach(spec: AgentSpec, r: EvalResult, prev: EvalResult | null, compile: CompileResult | null): Tip[] {
  const tips: Tip[] = [];
  const add = (concept: Concept, key: string, weight: number): void => {
    tips.push({ concept, key, weight });
  };
  if (compile?.warnings.includes('vague')) add('prompt', 'tipVague', 1);
  if (compile?.warnings.includes('conflict')) add('prompt', 'tipConflict', 0.9);
  if (compile?.warnings.includes('tooMuch')) add('objectives', 'tipTooMuch', 0.8);
  if (compile?.warnings.includes('toolConflict')) add('tools', 'tipToolConflict', 0.95);
  if (r.avgDeaths > 1.2 && spec.rules.retreatHp < 40) add('constraints', 'tipDeaths', 0.9);
  if (r.avgDeaths > 1.2 && spec.memory.recallSec === 0) add('memory', 'tipRecall', 0.6);
  if (spec.obj.steal >= 2 && r.avgStolen < 4) add('objectives', 'tipLowSteal', 0.6);
  if (spec.obj.fight >= 2 && r.avgKills < 0.5 && r.avgDeaths > 0.8) add('constraints', 'tipFightRatio', 0.7);
  if (r.finalGain < 3 && spec.planning.finalPush < 2) add('planning', 'tipFinal', 0.6);
  if (r.avgBuildings < 0.5 && spec.obj.buildings >= 2 && spec.tools.buildings) add('planning', 'tipHorizon', 0.5);
  if (spec.context.perception === 2 && r.avgRank > 3) add('context', 'tipContextWide', 0.55);
  if (spec.context.perception === 0 && r.avgArmy < 15) add('context', 'tipContextNarrow', 0.5);
  if (!spec.tools.shield && r.avgDeaths > 1) add('tools', 'tipShield', 0.5);
  if (spec.obj.recruit <= 1 && r.avgArmy < 15) add('objectives', 'tipRecruit', 0.65);
  if (prev && r.score < prev.score) add('evaluation', 'tipRegression', 0.85);
  if (prev && r.score > prev.score) add('feedback', 'tipProgress', 0.3);
  if (r.matches < 5) add('evaluation', 'tipSample', 0.2);
  if (!tips.length) add('feedback', 'tipIterate', 0.1);
  return tips.sort((a, b) => b.weight - a.weight).slice(0, 4);
}

// ------------------------------------------------------------------ academy progression

export const LEVELS = [
  { name: 'AI Beginner', xp: 0 },
  { name: 'Prompt Engineer', xp: 100 },
  { name: 'AI Strategist', xp: 250 },
  { name: 'Agent Architect', xp: 450 },
  { name: 'AI Master', xp: 700 },
] as const;

export function academyLevel(xp: number): { index: number; name: string; next: number | null } {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1]!.xp) i++;
  return { index: i, name: LEVELS[i]!.name, next: LEVELS[i + 1]?.xp ?? null };
}

export interface MissionContext {
  spec: AgentSpec;
  compile: CompileResult | null;
  result: EvalResult;
  prev: EvalResult | null;
  /** Scores of the last versions, oldest first (current last). */
  history: number[];
}

export interface Mission {
  id: string;
  concept: Concept;
  xp: number;
  check: (c: MissionContext) => boolean;
}

export const MISSIONS: readonly Mission[] = [
  { id: 'm1', concept: 'prompt', xp: 40, check: (c) => !!c.compile && c.compile.intents >= 2 && !c.compile.warnings.includes('vague') },
  { id: 'm2', concept: 'role', xp: 50, check: (c) => c.spec.role !== 'guardian' && c.result.avgRank <= 3 },
  { id: 'm3', concept: 'objectives', xp: 60, check: (c) => OBJECTIVES.some((k) => c.spec.obj[k] === 3) && OBJECTIVES.filter((k) => c.spec.obj[k] >= 2).length <= 2 && c.result.avgRank <= 2.7 },
  { id: 'm4', concept: 'constraints', xp: 60, check: (c) => c.result.avgDeaths <= 0.4 && c.result.avgRank <= 3 },
  { id: 'm5', concept: 'tools', xp: 50, check: (c) => Object.values(c.spec.tools).some((v) => !v) && c.result.avgRank <= 3 },
  { id: 'm6', concept: 'memory', xp: 60, check: (c) => c.spec.memory.recallSec > 0 && !!c.prev && c.result.avgDeaths < c.prev.avgDeaths },
  { id: 'm7', concept: 'planning', xp: 70, check: (c) => c.result.finalGain >= 22 },
  { id: 'm8', concept: 'context', xp: 60, check: (c) => c.spec.context.perception === 0 && c.result.avgRank <= 3 },
  { id: 'm9', concept: 'evaluation', xp: 70, check: (c) => !!c.prev && c.result.score > c.prev.score },
  { id: 'm10', concept: 'feedback', xp: 90, check: (c) => c.history.length >= 3 && c.history.slice(-3).every((s, i, a) => i === 0 || s > a[i - 1]!) },
  { id: 'm11', concept: 'evaluation', xp: 130, check: (c) => c.result.matches >= 5 && c.result.winRate >= 0.4 },
];

// ------------------------------------------------------------------ sharing

function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Compact share code (URL-safe). The prompt text is not shared, only the strategy. */
export function encodeSpec(spec: AgentSpec): string {
  const s = sanitizeSpec(spec);
  const t = s.tools;
  const arr = [
    s.name,
    ROLES.indexOf(s.role),
    ...OBJECTIVES.map((k) => s.obj[k]),
    s.rules.retreatHp,
    s.rules.fightRatio,
    s.rules.energyReserve,
    (t.hack ? 1 : 0) | (t.shield ? 2 : 0) | (t.dash ? 4 : 0) | (t.buildings ? 8 : 0),
    s.memory.commitment,
    s.memory.recallSec,
    s.planning.horizon,
    s.planning.finalPush,
    s.context.perception,
  ];
  return b64urlEncode(JSON.stringify(arr));
}

export function decodeSpec(code: string): AgentSpec | null {
  if (!/^[A-Za-z0-9_-]{8,400}$/.test(code)) return null;
  try {
    const a = JSON.parse(b64urlDecode(code)) as unknown;
    if (!Array.isArray(a) || a.length !== 16) return null;
    const n = (i: number): number => (typeof a[i] === 'number' ? (a[i] as number) : NaN);
    const bits = n(10);
    return sanitizeSpec({
      name: a[0],
      role: ROLES[n(1)],
      obj: Object.fromEntries(OBJECTIVES.map((k, i) => [k, n(2 + i)])),
      rules: { retreatHp: n(7), fightRatio: n(8), energyReserve: n(9) },
      tools: { hack: (bits & 1) !== 0, shield: (bits & 2) !== 0, dash: (bits & 4) !== 0, buildings: (bits & 8) !== 0 },
      memory: { commitment: n(11), recallSec: n(12) },
      planning: { horizon: n(13), finalPush: n(14) },
      context: { perception: n(15) },
    });
  } catch {
    return null;
  }
}
