/**
 * AI Lab screen: Academy (levels, missions, concepts), Design (prompt +
 * structured spec), Evaluate (headless benchmark, A/B, coach), Arena
 * (share code, duels, weekly challenge). Everything runs on the device.
 */
import {
  academyLevel,
  budgetUsed,
  coach,
  compilePrompt,
  compileSpec,
  CONCEPTS,
  decodeSpec,
  defaultSpec,
  encodeSpec,
  LEVELS,
  MISSIONS,
  OBJECTIVE_BUDGET,
  OBJECTIVES,
  ROLES,
  sanitizeSpec,
  type AgentSpec,
  type CompileResult,
  type EvalResult,
} from '../ai/agent.ts';
import { EVAL_SEEDS, Evaluator, type Contestant } from '../ai/evaluate.ts';
import { analytics } from './analytics.ts';
import { lt } from './lab-text.ts';
import { portalStore } from './portal.ts';

interface Version {
  spec: AgentSpec;
  result: EvalResult;
}
interface LabState {
  xp: number;
  done: string[];
  spec: AgentSpec;
  versions: Version[];
  weekly: Record<string, number>;
}

const KEY = 'botinvasion.lab';

function load(): LabState {
  try {
    const o = JSON.parse(portalStore.get(KEY) ?? 'null') as Partial<LabState> | null;
    if (o && typeof o === 'object') {
      return {
        xp: typeof o.xp === 'number' ? o.xp : 0,
        done: Array.isArray(o.done) ? o.done.filter((x) => typeof x === 'string') : [],
        spec: sanitizeSpec(o.spec),
        versions: Array.isArray(o.versions) ? o.versions.slice(-10).map((v) => ({ spec: sanitizeSpec(v.spec), result: v.result })) : [],
        weekly: o.weekly && typeof o.weekly === 'object' ? o.weekly : {},
      };
    }
  } catch {
    /* corrupted → fresh */
  }
  return { xp: 0, done: [], spec: defaultSpec(), versions: [], weekly: {} };
}

function save(s: LabState): void {
  try {
    portalStore.set(KEY, JSON.stringify(s));
  } catch {
    /* quota / private mode */
  }
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** ISO week key, used to pick this week's shared seeds. */
export function weekKey(now = Date.now()): string {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86_400_000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function weekSeeds(key: string): number[] {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return [0, 1, 2].map((i) => ((h + i * 7919) % 2147483646) + 1);
}

type Tab = 'academy' | 'design' | 'evaluate' | 'arena';

export class LabScreen {
  private st = load();
  private tab: Tab = 'academy';
  private compiled: CompileResult | null = null;
  private running = false;
  private lastTips: string[] = [];
  private newMissions: string[] = [];
  private rival: AgentSpec | null = null;
  private duelText = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly o: { onBack: () => void; flash: (s: string) => void; click: () => void; rivalCode?: string | null },
  ) {
    if (o.rivalCode) {
      this.rival = decodeSpec(o.rivalCode);
      if (this.rival) this.tab = 'arena';
    }
    this.render();
  }

  private get T(): ReturnType<typeof lt> {
    return lt();
  }

  private render(): void {
    const T = this.T;
    const lvl = academyLevel(this.st.xp);
    const nextXp = lvl.next ?? LEVELS.at(-1)!.xp;
    const prevXp = LEVELS[lvl.index]!.xp;
    const pct = lvl.next ? ((this.st.xp - prevXp) / (nextXp - prevXp)) * 100 : 100;
    const tabs: Tab[] = ['academy', 'design', 'evaluate', 'arena'];
    this.root.innerHTML = `<div class="lab">
      <header class="lab-top">
        <button class="sec-btn" data-a="back">${T.ui.back}</button>
        <h2>🧠 ${T.ui.title}</h2>
        <div class="lab-lvl"><b>${lvl.name}</b><span>${this.st.xp} ${T.ui.xp}${lvl.next ? ` / ${lvl.next}` : ''}</span><div class="xp-bar"><div class="xp-fill" style="width:${pct}%"></div></div></div>
      </header>
      <nav class="lab-tabs">${tabs.map((k) => `<button data-tab="${k}" class="${k === this.tab ? 'on' : ''}">${T.ui[k]}</button>`).join('')}</nav>
      <section class="lab-body">${this.body()}</section>
    </div>`;
    this.bind();
  }

  private body(): string {
    switch (this.tab) {
      case 'academy':
        return this.academy();
      case 'design':
        return this.design();
      case 'evaluate':
        return this.evaluate();
      default:
        return this.arena();
    }
  }

  private academy(): string {
    const T = this.T;
    const adv = academyLevel(this.st.xp).index >= 2;
    const missions = MISSIONS.map((m) => {
      const done = this.st.done.includes(m.id);
      return `<li class="${done ? 'done' : ''}"><span class="chip c-${m.concept}">${esc(T.concept[m.concept].name)}</span><b>${done ? '✓ ' : ''}${esc(T.mission[m.id]!.title)}</b><em>${esc(T.mission[m.id]!.desc)}</em><i>+${m.xp}</i></li>`;
    }).join('');
    const concepts = CONCEPTS.map((c) => `<details><summary><span class="chip c-${c}">${esc(T.concept[c].name)}</span></summary><p>${esc(T.concept[c].basic)}</p>${adv ? `<p class="adv">${esc(T.concept[c].adv)}</p>` : ''}</details>`).join('');
    const levels = LEVELS.map((l, i) => `<li class="${i <= academyLevel(this.st.xp).index ? 'on' : ''}">${l.name}<small>${l.xp}</small></li>`).join('');
    return `<div class="lab-cols"><div><h3>${T.ui.missions}</h3><ol class="missions">${missions}</ol></div>
      <div><ol class="levels">${levels}</ol><h3>${T.ui.concepts}</h3><div class="concepts">${concepts}</div></div></div>`;
  }

  private sel(path: string, value: number, labels: string[]): string {
    return `<select data-s="${path}">${labels.map((l, i) => `<option value="${i}" ${i === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  }

  private design(): string {
    const T = this.T;
    const s = this.st.spec;
    const lv = [T.ui.lvl0!, T.ui.lvl1!, T.ui.lvl2!];
    const ob = [T.ui.obj0!, T.ui.obj1!, T.ui.obj2!, T.ui.obj3!];
    const c = this.compiled;
    const trace = c
      ? `<div class="trace"><h4>${T.ui.understood}</h4>${c.trace.length ? `<ul>${c.trace.map((l) => `<li><span class="chip c-${l.concept}">${esc(T.concept[l.concept].name)}</span>« ${esc(l.phrase)} » → <code>${esc(l.effect)}</code></li>`).join('')}</ul>` : `<p>${T.ui.nothing}</p>`}${c.warnings.map((w) => `<p class="warn">⚠ ${esc(T.warn[w])}</p>`).join('')}</div>`
      : '';
    const used = budgetUsed(s);
    const num = (path: string, v: number, min: number, max: number, step = 1): string => `<input type="number" data-n="${path}" value="${v}" min="${min}" max="${max}" step="${step}">`;
    return `<div class="lab-cols">
      <div class="prompt-box">
        <label>${T.ui.promptLabel}<textarea maxlength="280" data-a="prompt" placeholder="${esc(T.ui.promptPh!)}">${esc(s.prompt)}</textarea></label>
        <button class="play-btn" data-a="compile">${T.ui.compile}</button>
        ${trace}
      </div>
      <div class="spec">
        <label>${T.ui.name}<input data-a="name" maxlength="16" value="${esc(s.name)}"></label>
        <fieldset><legend><span class="chip c-role">${T.concept.role.name}</span></legend>
          <select data-s="role">${ROLES.map((r) => `<option value="${r}" ${r === s.role ? 'selected' : ''}>${esc(T.role[r].name)} — ${esc(T.role[r].desc)}</option>`).join('')}</select></fieldset>
        <fieldset><legend><span class="chip c-objectives">${T.ui.objectives}</span> <small class="${used > OBJECTIVE_BUDGET ? 'over' : ''}">${T.ui.budget} ${used}/${OBJECTIVE_BUDGET}</small></legend>
          ${OBJECTIVES.map((k) => `<label class="row">${esc(T.obj[k])}${this.sel(`obj.${k}`, s.obj[k], ob)}</label>`).join('')}</fieldset>
        <fieldset><legend><span class="chip c-constraints">${T.ui.rules}</span></legend>
          <label class="row">${T.ui.retreatHp}${num('rules.retreatHp', s.rules.retreatHp, 0, 60, 5)}</label>
          <label class="row">${T.ui.fightRatio}${num('rules.fightRatio', s.rules.fightRatio, 70, 150, 5)}</label>
          <label class="row">${T.ui.energyReserve}${num('rules.energyReserve', s.rules.energyReserve, 0, 60, 2)}</label></fieldset>
        <fieldset><legend><span class="chip c-tools">${T.ui.tools}</span></legend>
          ${(['hack', 'shield', 'dash', 'buildings'] as const).map((k) => `<label class="tog"><input type="checkbox" data-t="${k}" ${s.tools[k] ? 'checked' : ''}>${T.ui[`tool_${k}`]}</label>`).join('')}</fieldset>
        <fieldset><legend><span class="chip c-memory">${T.ui.memory}</span></legend>
          <label class="row">${T.ui.commitment}${this.sel('memory.commitment', s.memory.commitment, lv)}</label>
          <label class="row">${T.ui.recallSec}${num('memory.recallSec', s.memory.recallSec, 0, 10)}</label></fieldset>
        <fieldset><legend><span class="chip c-planning">${T.ui.planning}</span></legend>
          <label class="row">${T.ui.horizon}${this.sel('planning.horizon', s.planning.horizon, lv)}</label>
          <label class="row">${T.ui.finalPush}${this.sel('planning.finalPush', s.planning.finalPush, lv)}</label></fieldset>
        <fieldset><legend><span class="chip c-context">${T.ui.context}</span></legend>
          <label class="row">${T.ui.perception}${this.sel('context.perception', s.context.perception, lv)}</label></fieldset>
      </div></div>`;
  }

  private metricsTable(cur: EvalResult, prev: EvalResult | null): string {
    const T = this.T;
    const rows: [keyof EvalResult, boolean, (v: number) => string][] = [
      ['score', true, (v) => String(Math.round(v))],
      ['avgRank', false, (v) => v.toFixed(2)],
      ['winRate', true, (v) => `${Math.round(v * 100)} %`],
      ['avgArmy', true, (v) => v.toFixed(1)],
      ['avgStolen', true, (v) => v.toFixed(1)],
      ['avgBuildings', true, (v) => v.toFixed(1)],
      ['avgDeaths', false, (v) => v.toFixed(2)],
      ['finalGain', true, (v) => v.toFixed(1)],
    ];
    return `<table class="metrics"><tr><th>${T.ui.metric}</th><th>${T.ui.current}</th>${prev ? `<th>${T.ui.previous}</th>` : ''}</tr>${rows
      .map(([k, up, f]) => {
        const v = cur[k];
        const p = prev?.[k];
        const better = p === undefined || v === p ? '' : (v > p) === up ? 'up' : 'down';
        return `<tr><td>${T.ui[k]}</td><td class="${better}">${f(v)}</td>${prev ? `<td>${f(p!)}</td>` : ''}</tr>`;
      })
      .join('')}</table>`;
  }

  private evaluate(): string {
    const T = this.T;
    const v = this.st.versions;
    const cur = v.at(-1);
    const prev = v.at(-2) ?? null;
    const tips = this.lastTips.length ? `<div class="coach"><h4>🎓 ${T.ui.coach}</h4><ul>${this.lastTips.map((k) => `<li>${esc(T.tip[k] ?? k)}</li>`).join('')}</ul></div>` : '';
    const newM = this.newMissions.length ? `<p class="mission-ok">🏅 ${T.ui.missionDone} : ${this.newMissions.map((id) => esc(T.mission[id]!.title)).join(', ')}</p>` : '';
    const hist = v.length ? `<h4>${T.ui.versions}</h4><ol class="versions">${v.map((x, i) => `<li>v${i + 1} · ${esc(x.spec.name)} · <b>${x.result.score}</b> · #${x.result.avgRank.toFixed(1)}</li>`).join('')}</ol>` : '';
    return `<div class="lab-cols"><div>
      <div class="acts"><button class="play-btn" data-a="quick" ${this.running ? 'disabled' : ''}>${T.ui.quick}</button><button class="sec-btn" data-a="full" ${this.running ? 'disabled' : ''}>${T.ui.full}</button></div>
      <p class="eval-status">${this.running ? T.ui.running : ''}</p><div class="mo-bar eval-bar"><i></i></div>
      ${cur ? this.metricsTable(cur.result, prev?.result ?? null) : `<p class="netstate">${T.ui.noResult}</p>`}
    </div><div>${newM}${tips}${hist}</div></div>`;
  }

  private arena(): string {
    const T = this.T;
    const wk = weekKey();
    const best = this.st.weekly[wk];
    return `<div class="lab-cols"><div>
      <button class="play-btn" data-a="share">🔗 ${T.ui.share}</button>
      <label>${T.ui.challenger}<input data-a="code" placeholder="…" value=""></label>
      ${this.rival ? `<p>🤖 ${T.ui.loaded} : <b>${esc(this.rival.name)}</b></p>` : ''}
      <button class="online-btn small" data-a="duel" ${this.rival && !this.running ? '' : 'disabled'}>⚔ ${T.ui.duel}</button>
      <p class="duel-res">${esc(this.duelText)}</p>
      <div class="mo-bar eval-bar"><i></i></div>
    </div><div>
      <h3>🏆 ${T.ui.weekly} · ${wk}</h3><p class="netstate">${T.ui.weeklyDesc}</p>
      ${best !== undefined ? `<p>${T.ui.best} : <b>${best}</b></p>` : ''}
      <button class="sec-btn" data-a="weekly" ${this.running ? 'disabled' : ''}>▶ ${T.ui.weekly}</button>
      <p class="fair">${T.ui.fair}</p>
    </div></div>`;
  }

  private bind(): void {
    const q = <T extends Element>(s: string): T | null => this.root.querySelector<T>(s);
    const click = (s: string, fn: () => void): void => {
      this.root.querySelectorAll(s).forEach((n) =>
        n.addEventListener('click', () => {
          this.o.click();
          fn();
        }),
      );
    };
    click('[data-a="back"]', () => this.o.onBack());
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.o.click();
        this.tab = b.dataset.tab as Tab;
        this.render();
      }),
    );
    click('[data-a="compile"]', () => {
      const text = q<HTMLTextAreaElement>('[data-a="prompt"]')!.value;
      this.compiled = compilePrompt(text, this.st.spec);
      this.st.spec = { ...this.compiled.spec, name: this.st.spec.name };
      save(this.st);
      this.render();
    });
    q<HTMLInputElement>('[data-a="name"]')?.addEventListener('change', (e) => {
      this.st.spec = sanitizeSpec({ ...this.st.spec, name: (e.target as HTMLInputElement).value });
      save(this.st);
    });
    q<HTMLTextAreaElement>('[data-a="prompt"]')?.addEventListener('change', (e) => {
      this.st.spec.prompt = (e.target as HTMLTextAreaElement).value.slice(0, 280);
      save(this.st);
    });
    const setPath = (path: string, value: unknown): void => {
      const s = JSON.parse(JSON.stringify(this.st.spec)) as Record<string, Record<string, unknown> | unknown>;
      const [a, b] = path.split('.') as [string, string | undefined];
      if (b) (s[a] as Record<string, unknown>)[b] = value;
      else s[a] = value;
      this.st.spec = sanitizeSpec(s);
      this.compiled = null;
      save(this.st);
      this.render();
    };
    this.root.querySelectorAll<HTMLSelectElement>('[data-s]').forEach((el) => el.addEventListener('change', () => setPath(el.dataset.s!, el.dataset.s === 'role' ? el.value : Number(el.value))));
    this.root.querySelectorAll<HTMLInputElement>('[data-n]').forEach((el) => el.addEventListener('change', () => setPath(el.dataset.n!, Number(el.value))));
    this.root.querySelectorAll<HTMLInputElement>('[data-t]').forEach((el) => el.addEventListener('change', () => setPath(`tools.${el.dataset.t}`, el.checked)));
    click('[data-a="quick"]', () => void this.runEval(3));
    click('[data-a="full"]', () => void this.runEval(5));
    click('[data-a="share"]', () => void this.share());
    q<HTMLInputElement>('[data-a="code"]')?.addEventListener('change', (e) => {
      const raw = (e.target as HTMLInputElement).value.trim();
      const code = raw.includes('agent=') ? (new URL(raw, location.href).searchParams.get('agent') ?? '') : raw;
      this.rival = decodeSpec(code);
      if (!this.rival) this.o.flash(this.T.ui.invalid!);
      this.render();
    });
    click('[data-a="duel"]', () => void this.runDuel());
    click('[data-a="weekly"]', () => void this.runWeekly());
  }

  private async run(contestants: Contestant[], seeds: number[], durationSec: number): Promise<EvalResult[]> {
    this.running = true;
    this.render();
    const ev = new Evaluator(contestants, seeds, durationSec);
    const bar = (): HTMLElement | null => this.root.querySelector<HTMLElement>('.eval-bar i');
    for (;;) {
      const t0 = performance.now();
      let done = false;
      while (!done && performance.now() - t0 < 30) done = ev.advance(20);
      const b = bar();
      if (b) b.style.width = `${Math.round(ev.progress * 100)}%`;
      if (done) break;
      await new Promise((r) => setTimeout(r, 0));
    }
    this.running = false;
    return ev.results();
  }

  private async runEval(n: number): Promise<void> {
    if (this.running) return;
    const spec = this.st.spec;
    const [result] = await this.run([{ name: spec.name, brain: compileSpec(spec) }], EVAL_SEEDS.slice(0, n), 90);
    const prev = this.st.versions.at(-1)?.result ?? null;
    this.st.versions.push({ spec: JSON.parse(JSON.stringify(spec)) as AgentSpec, result: result! });
    this.st.versions = this.st.versions.slice(-10);
    const compile = this.compiled ?? (spec.prompt ? compilePrompt(spec.prompt, spec) : null);
    this.lastTips = coach(spec, result!, prev, compile).map((t) => t.key);
    const ctx = { spec, compile, result: result!, prev, history: this.st.versions.map((v) => v.result.score) };
    this.newMissions = MISSIONS.filter((m) => !this.st.done.includes(m.id) && m.check(ctx)).map((m) => m.id);
    for (const id of this.newMissions) {
      this.st.done.push(id);
      this.st.xp += MISSIONS.find((m) => m.id === id)!.xp;
      analytics.track('academy_mission', { id });
    }
    analytics.track('agent_eval', { n, score: result!.score });
    save(this.st);
    this.tab = 'evaluate';
    this.render();
  }

  private async runDuel(): Promise<void> {
    if (!this.rival || this.running) return;
    const me = this.st.spec;
    const rival = { ...this.rival, name: this.rival.name === me.name ? `${this.rival.name}-2` : this.rival.name };
    const [a, b] = await this.run(
      [
        { name: me.name, brain: compileSpec(me) },
        { name: rival.name, brain: compileSpec(rival) },
      ],
      EVAL_SEEDS.slice(0, 3),
      90,
    );
    const T = this.T;
    const winner = a!.score >= b!.score ? me.name : rival.name;
    this.duelText = `${me.name} ${a!.score} ${T.ui.vs} ${rival.name} ${b!.score} → ${winner} ${T.ui.win}`;
    analytics.track('agent_eval', { n: 3, duel: true });
    this.render();
  }

  private async runWeekly(): Promise<void> {
    if (this.running) return;
    const wk = weekKey();
    const [r] = await this.run([{ name: this.st.spec.name, brain: compileSpec(this.st.spec) }], weekSeeds(wk), 90);
    this.st.weekly[wk] = Math.max(this.st.weekly[wk] ?? -Infinity, r!.score);
    save(this.st);
    this.o.flash(`${this.T.ui.weekly} : ${r!.score}`);
    this.render();
  }

  private async share(): Promise<void> {
    const url = `${location.origin}${location.pathname}?agent=${encodeSpec(this.st.spec)}`;
    const text = `${this.T.ui.shareText} ${this.st.spec.name}`;
    analytics.track('invite_share', { channel: 'agent' });
    try {
      if ('share' in navigator) {
        await navigator.share({ title: 'BOT INVASION — AI LAB', text, url });
        return;
      }
    } catch {
      /* copy instead */
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      this.o.flash('✓');
    } catch {
      this.o.flash(url);
    }
  }
}
