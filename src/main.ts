import './styles.css';
import { SHAPES, shapeById } from './shapes';
import { OFFERED_STYLES, styleById } from './styles';
import type { BowSize, WrapOptions, WrapPlan } from './styles/types';
import { renderCutPlan } from './ui/cutPlan';
import { fmtCut, fmtLong, fromUnit, toUnit, type Unit } from './units';
import { WrapScene } from './viz/scene';
import { PAPER_LOOKS, type PaperLook } from './viz/textures';

// ---------------------------------------------------------------- state ----

interface AppState {
  unit: Unit;
  shape: string;
  dims: Record<string, number>; // cm
  style: string;
  roll: string; // preset id or 'custom'
  rollCustom: number; // cm
  look: PaperLook;
  directional: boolean;
  patternUp: 'along' | 'across';
  tape: 'regular' | 'double';
  hem: boolean;
  ribbon: boolean;
  bow: BowSize;
  overlap: number; // cm
  hemWidth: number; // cm
  extra: Record<string, Record<string, number>>; // per style, cm/counts
}

const ROLLS = [
  { id: 'us30', label: '30″ (standard US roll)', cm: 30 * 2.54 },
  { id: 'us24', label: '24″', cm: 24 * 2.54 },
  { id: 'us36', label: '36″ (wide)', cm: 36 * 2.54 },
  { id: 'eu70', label: '70 cm (standard EU roll)', cm: 70 },
  { id: 'eu50', label: '50 cm', cm: 50 },
  { id: 'custom', label: 'Other width…', cm: 0 },
];

// Storage keys keep the app's old name (Wrap Bench) so saved settings survive the rename.
const STORAGE_KEY = 'wrap-bench:v1';
const guessUnit: Unit = /^en-(US|LR|MM)/.test(navigator.language) ? 'in' : 'cm';

const defaults: AppState = {
  unit: guessUnit,
  shape: 'box',
  dims: Object.fromEntries(shapeById('box').params.map((p) => [p.key, guessUnit === 'in' && p.defaultIn ? p.defaultIn * 2.54 : p.defaultCm])),
  style: 'classic',
  roll: guessUnit === 'in' ? 'us30' : 'eu70',
  rollCustom: 76.2,
  look: 'stripes',
  directional: false,
  patternUp: 'along',
  tape: 'regular',
  hem: false,
  ribbon: true,
  bow: 'medium',
  overlap: 2.5,
  hemWidth: 1.5,
  extra: {},
};

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved: AppState = { ...defaults, ...JSON.parse(raw) };
      // A parked style may have been saved before it was hidden.
      if (styleById(saved.style).hidden || styleById(saved.style).id !== saved.style) saved.style = 'classic';
      return saved;
    }
  } catch { /* ignore broken storage */ }
  return structuredClone(defaults);
}
const state: AppState = load();
const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode */ } };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ------------------------------------------------------------- inputs ------

const rollWidth = () => (state.roll === 'custom' ? state.rollCustom : ROLLS.find((r) => r.id === state.roll)!.cm);
/** Values shown in inputs: lengths in the current unit, nicely rounded. */
const show = (cm: number) => {
  const f = state.unit === 'in' ? 100 : 10;
  return String(Math.round(toUnit(cm, state.unit) * f) / f);
};

function numberField(label: string, valueCm: number, onChange: (cm: number) => void, opts: { hint?: string; count?: boolean; min?: number } = {}) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  const span = document.createElement('span');
  span.textContent = label;
  const inner = document.createElement('span');
  inner.className = 'with-unit';
  const input = document.createElement('input');
  input.type = 'number';
  input.inputMode = 'decimal';
  input.step = opts.count ? '1' : state.unit === 'in' ? '0.125' : '0.5';
  input.min = String(opts.min ?? 0);
  input.value = opts.count ? String(valueCm) : show(valueCm);
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    if (!Number.isFinite(v) || v <= 0) return;
    onChange(opts.count ? Math.round(v) : fromUnit(v, state.unit));
  });
  inner.appendChild(input);
  if (!opts.count) {
    const u = document.createElement('em');
    u.className = 'u';
    u.textContent = state.unit === 'in' ? 'in' : 'cm';
    inner.appendChild(u);
  }
  wrap.append(span, inner);
  if (opts.hint) {
    const s = document.createElement('small');
    s.textContent = opts.hint;
    wrap.appendChild(s);
  }
  return wrap;
}

function buildInputs() {
  // Units
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="unit"]')) {
    r.checked = r.value === state.unit;
    r.onchange = () => { state.unit = r.value as Unit; buildInputs(); update(); };
  }
  // Shape (only boxes today; the select is ready for more)
  const shapeSel = $<HTMLSelectElement>('shape');
  shapeSel.replaceChildren(...SHAPES.map((s) => new Option(s.label, s.id, false, s.id === state.shape)));
  $('shape-wrap').hidden = SHAPES.length < 2;
  shapeSel.onchange = () => { state.shape = shapeSel.value; buildInputs(); update(); };

  const shape = shapeById(state.shape);
  $('dims').replaceChildren(...shape.params.map((p) =>
    numberField(p.label, state.dims[p.key] ?? p.defaultCm, (cm) => { state.dims[p.key] = cm; update(); }, { min: toUnit(p.minCm, state.unit) })));

  // Styles
  const styles = $('styles');
  styles.replaceChildren(...OFFERED_STYLES.filter((s) => s.supports.includes(state.shape)).map((s) => {
    const l = document.createElement('label');
    l.className = 'style-pick';
    l.innerHTML = `<input type="radio" name="style" value="${s.id}" ${s.id === state.style ? 'checked' : ''} />
      <span class="face"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${s.icon}"/></svg>${s.label}</span>`;
    l.querySelector('input')!.onchange = () => { state.style = s.id; buildStyleOptions(); update(true); };
    return l;
  }));
  buildStyleOptions();

  // Paper
  const roll = $<HTMLSelectElement>('roll');
  roll.replaceChildren(...ROLLS.map((r) => new Option(r.label, r.id, false, r.id === state.roll)));
  roll.onchange = () => { state.roll = roll.value; syncVisibility(); update(); };
  const rc = $<HTMLInputElement>('roll-custom');
  rc.value = show(state.rollCustom);
  rc.oninput = () => { const v = parseFloat(rc.value); if (v > 0) { state.rollCustom = fromUnit(v, state.unit); update(); } };

  const looks = $('looks');
  looks.replaceChildren(...PAPER_LOOKS.filter((l) => l.id !== 'pines').map((l) => {
    const lab = document.createElement('label');
    lab.className = 'swatch';
    lab.title = l.label;
    lab.innerHTML = `<input type="radio" name="look" value="${l.id}" aria-label="${l.label}" ${l.id === state.look ? 'checked' : ''}/><span style="background:${l.swatch}"></span>`;
    lab.querySelector('input')!.onchange = () => { state.look = l.id; update(); };
    return lab;
  }));

  const dir = $<HTMLInputElement>('directional');
  dir.checked = state.directional;
  dir.onchange = () => { state.directional = dir.checked; syncVisibility(); update(); };
  const pu = $<HTMLSelectElement>('pattern-up');
  pu.value = state.patternUp;
  pu.onchange = () => { state.patternUp = pu.value as 'along' | 'across'; update(); };

  // Finishing
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="tape"]')) {
    r.checked = r.value === state.tape;
    r.onchange = () => { state.tape = r.value as 'regular' | 'double'; update(); };
  }
  const hem = $<HTMLInputElement>('hem');
  hem.checked = state.hem;
  hem.onchange = () => { state.hem = hem.checked; update(); };
  const rib = $<HTMLInputElement>('ribbon');
  rib.checked = state.ribbon;
  rib.onchange = () => { state.ribbon = rib.checked; syncVisibility(); update(); };
  const bow = $<HTMLSelectElement>('bow');
  bow.value = state.bow;
  bow.onchange = () => { state.bow = bow.value as BowSize; update(); };
  const ov = $<HTMLInputElement>('overlap');
  ov.value = show(state.overlap);
  ov.oninput = () => { const v = parseFloat(ov.value); if (v > 0) { state.overlap = fromUnit(v, state.unit); update(); } };
  const hw = $<HTMLInputElement>('hem-width');
  hw.value = show(state.hemWidth);
  hw.oninput = () => { const v = parseFloat(hw.value); if (v > 0) { state.hemWidth = fromUnit(v, state.unit); update(); } };
  for (const u of document.querySelectorAll('.u')) u.textContent = state.unit === 'in' ? 'in' : 'cm';
  syncVisibility();
}

function buildStyleOptions() {
  const s = styleById(state.style);
  $('style-blurb').textContent = s.blurb;
  const box = $('style-options');
  const vals = (state.extra[s.id] ??= {});
  box.replaceChildren(...(s.options ?? []).map((opt) => {
    vals[opt.key] ??= opt.default;
    return numberField(opt.label, vals[opt.key], (v) => { vals[opt.key] = v; update(); }, {
      hint: opt.hint, count: opt.kind === 'count', min: opt.kind === 'count' ? opt.min : toUnit(opt.min, state.unit),
    });
  }));
}

function syncVisibility() {
  $('roll-custom-wrap').hidden = state.roll !== 'custom';
  $('pattern-up-wrap').hidden = !state.directional;
  $('looks').classList.toggle('disabled', state.directional);
  $('bow-wrap').hidden = !state.ribbon;
  // Hem and tape choice don't apply to the cloth wrap.
  const cloth = state.style === 'furoshiki';
  $<HTMLInputElement>('hem').closest('label')!.hidden = cloth || state.style === 'diagonal' || state.style === 'pleated';
  $<HTMLInputElement>('ribbon').closest('label')!.hidden = cloth;
  if (cloth) $('bow-wrap').hidden = true;
}

// --------------------------------------------------------------- plan ------

function options(): WrapOptions {
  return {
    unit: state.unit,
    rollWidth: rollWidth(),
    tape: state.tape,
    hem: state.hem && (state.style === 'classic' || state.style === 'pillow'),
    hemWidth: state.hemWidth,
    overlap: state.overlap,
    ribbon: state.ribbon && state.style !== 'furoshiki',
    bow: state.bow,
    directional: state.directional,
    patternUp: state.patternUp,
    extra: state.extra[state.style] ?? {},
  };
}

let plan: WrapPlan | null = null;
const viewport = $('viewport');
const scene = new WrapScene(viewport);

function renderFigures(p: WrapPlan, o: WrapOptions) {
  const u = o.unit;
  const fig = $('cut-figures');
  const isCloth = p.material === 'cloth-or-paper';
  const trim = p.trimAcross && Math.abs(p.trimAcross - o.rollWidth) > 0.4;
  const isSquare = Math.abs(p.across - p.along) < 0.01;
  fig.innerHTML = `
    <p class="lead">${isCloth ? 'You need a square of cloth or thin paper' : 'Cut this much off the roll'}</p>
    <p class="big">${fmtCut(p.cutLength, u)}${isSquare ? `<small>× ${fmtCut(p.across, u)} square</small>` : ''}</p>
    ${!isCloth && trim && !isSquare ? `<p class="then">then trim the width to <strong>${fmtCut(p.across, u)}</strong></p>` : ''}
    ${!isCloth && trim && isSquare ? `<p class="then">then trim the width to <strong>${fmtCut(p.across, u)}</strong> to make it square</p>` : ''}
  `;
  const msgs = $('messages');
  msgs.replaceChildren(
    ...p.errors.map((t) => msg('error', t)),
    ...p.warnings.map((t) => msg('warn', t)),
    ...p.notes.map((t) => msg('note', t)),
  );
  const dl = $('materials');
  const cloth = p.material === 'cloth-or-paper';
  const rows: [string, string][] = [
    ['Place the box', p.placement],
    ['Orientation', p.orientation],
    ['Tape', p.tapeSummary],
  ];
  if (p.ribbonLength) rows.push(['Ribbon', `${fmtLong(p.ribbonLength, u)} for a cross tie and ${state.bow} bow`]);
  rows.push([cloth ? 'Square size' : 'Sheet size', `${fmtCut(p.across, u)} × ${fmtCut(p.along, u)}`]);
  dl.replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    return [dt, dd];
  }));
}

function msg(kind: string, text: string) {
  const p = document.createElement('p');
  p.className = `msg ${kind}`;
  p.textContent = text;
  return p;
}

let updateTimer = 0;
function update(resetSteps = false) {
  save();
  renderSummaries();
  clearTimeout(updateTimer);
  updateTimer = window.setTimeout(() => replan(resetSteps), 80);
}

function replan(resetSteps: boolean) {
  const shape = shapeById(state.shape);
  const problems = shape.validate(state.dims);
  renderBoxPreview();
  if (problems.length) {
    $('messages').replaceChildren(...problems.map((t) => msg('error', t)));
    renderNeed(problems[0]);
    return;
  }
  const o = options();
  const prevSteps = plan?.model.steps.length ?? 0;
  plan = styleById(state.style).plan({ shape: state.shape, dims: state.dims, options: o });
  scene.setPlan(plan, { look: state.look, options: o });
  renderFigures(plan, o);
  renderNeed(plan.errors[0] ?? null);
  renderCutPlan($('mat'), plan, o);
  buildStepUI();
  const n = plan.model.steps.length;
  if (resetSteps || prevSteps !== n) {
    player.goto(1, true);
    scene.setView(plan.model.steps[0].view ?? 'iso', true, 1);
  } else {
    player.goto(Math.min(player.step, n), true);
  }
}

// ----------------------------------------------- summaries and preview -----

const LOOK_LABEL = (id: PaperLook) => PAPER_LOOKS.find((l) => l.id === id)?.label.toLowerCase() ?? id;

/** One-line summaries on the collapsed Paper and Finishing rows. */
function renderSummaries() {
  const r = ROLLS.find((x) => x.id === state.roll)!;
  const rollText = state.roll === 'custom' ? `${show(state.rollCustom)} ${state.unit} roll` : `${r.label.replace(/ \(.*\)/, '')} roll`;
  const paper = [rollText, state.directional ? `pattern runs ${state.patternUp} the roll` : LOOK_LABEL(state.look)];
  $('paper-sum').textContent = paper.join(' · ');

  const s = styleById(state.style);
  const finish = [state.tape === 'double' ? 'Double-sided tape' : 'Regular tape'];
  if (state.hem && (s.id === 'classic' || s.id === 'pillow')) finish.push('hem');
  if (s.id !== 'furoshiki') finish.push(state.ribbon ? `ribbon, ${state.bow} bow` : 'no ribbon');
  $('finish-sum').textContent = finish.join(' · ');
}

/** The bottom bar on Measure: how much paper, or what's wrong. */
function renderNeed(error: string | null) {
  const need = $('need');
  need.classList.toggle('error', !!error);
  if (error) { need.textContent = error; return; }
  if (!plan) return;
  const o = options();
  const roll = state.roll === 'custom' ? `${show(state.rollCustom)} ${state.unit}` : ROLLS.find((x) => x.id === state.roll)!.label.replace(/ \(.*\)/, '');
  need.innerHTML = plan.material === 'cloth-or-paper'
    ? `You'll need a <strong>${fmtCut(plan.cutLength, o.unit)}</strong> square`
    : `You'll need <strong>${fmtCut(plan.cutLength, o.unit)}</strong> off your ${roll} roll`;
}

/** A simple isometric box with its dimensions, so you can check what you typed. */
function renderBoxPreview() {
  const svg = $('box-preview');
  const shape = shapeById(state.shape);
  const [a, b, c] = shape.params.map((p) => state.dims[p.key] ?? p.defaultCm);
  if (![a, b, c].every((v) => Number.isFinite(v) && v > 0)) { svg.replaceChildren(); return; }
  const cos = Math.cos(Math.PI / 6), sin = Math.sin(Math.PI / 6);
  // Length runs down-right, width down-left, height up.
  const iso = (x: number, z: number, y: number): [number, number] => [(x - z) * cos, (x + z) * sin - y];
  const corners = [iso(0, 0, 0), iso(a, 0, 0), iso(0, b, 0), iso(a, b, 0), iso(0, 0, c), iso(a, 0, c), iso(0, b, c), iso(a, b, c)];
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = Math.min(300 / (maxX - minX), 210 / (maxY - minY));
  const P = (x: number, z: number, y: number) => {
    const [px, py] = iso(x, z, y);
    return [(px - (minX + maxX) / 2) * k + 200, (py - (minY + maxY) / 2) * k + 140] as [number, number];
  };
  const poly = (pts: [number, number][], cls: string) => `<polygon class="${cls}" points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`;
  const top = poly([P(0, 0, c), P(a, 0, c), P(a, b, c), P(0, b, c)], 'box-top');
  const left = poly([P(a, 0, c), P(a, b, c), P(a, b, 0), P(a, 0, 0)], 'box-left');
  const right = poly([P(0, b, c), P(a, b, c), P(a, b, 0), P(0, b, 0)], 'box-right');
  const off = 12;
  const line = (p: [number, number], q: [number, number], dx: number, dy: number) =>
    `<path class="box-dim" d="M${(p[0] + dx).toFixed(1)} ${(p[1] + dy).toFixed(1)} L${(q[0] + dx).toFixed(1)} ${(q[1] + dy).toFixed(1)}"/>`;
  const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const label = (pt: number[], dx: number, dy: number, text: string, anchor = 'middle') =>
    `<text class="box-label" x="${(pt[0] + dx).toFixed(1)}" y="${(pt[1] + dy).toFixed(1)}" text-anchor="${anchor}">${text}</text>`;
  const u = state.unit;
  const L1 = P(0, b, 0), L2 = P(a, b, 0); // length edge, front-left bottom
  const W1 = P(a, 0, 0), W2 = P(a, b, 0); // width edge, front-right bottom
  const H1 = P(a, 0, 0), H2 = P(a, 0, c); // height edge, right side
  svg.innerHTML = top + left + right
    + line(L1, L2, -off * cos, off * sin) + label(mid(L1, L2), -off * 2.6, off * 2.2, `${show(a)} ${u}`)
    + line(W1, W2, off * cos, off * sin) + label(mid(W1, W2), off * 2.6, off * 2.2, `${show(b)} ${u}`)
    + line(H1, H2, off, 0) + label(mid(H1, H2), off * 1.8, 6, `${show(c)} ${u}`, 'start');
  svg.setAttribute('aria-label', `Box, ${shape.params.map((p, i) => `${p.label.toLowerCase()} ${show([a, b, c][i])} ${u}`).join(', ')}`);
}

// -------------------------------------------------------------- phases -----

type Phase = 'measure' | 'cut' | 'fold';
const PHASES: Phase[] = ['measure', 'cut', 'fold'];
let phase: Phase = 'measure';
const phaseFromHash = (): Phase => (PHASES as string[]).includes(location.hash.slice(1)) ? (location.hash.slice(1) as Phase) : 'measure';

function setPhase(next: Phase, focus = true) {
  phase = next;
  document.body.dataset.phase = next;
  for (const sec of document.querySelectorAll<HTMLElement>('.phase')) sec.hidden = sec.dataset.phase !== next;
  const idx = PHASES.indexOf(next);
  document.querySelectorAll<HTMLButtonElement>('.phase-nav button').forEach((b, i) => {
    b.classList.toggle('done', i < idx);
    b.querySelector('.num')!.textContent = i < idx ? '✓' : String(i + 1);
    if (i === idx) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.phase-nav .joint').forEach((j, i) => j.classList.toggle('done', i < idx));
  if (next !== 'fold' && player.playing) { player.playing = false; syncButtons(); }
  if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
  if (focus) {
    window.scrollTo(0, 0);
    const heading = { measure: 'measure-h', cut: 'cut-h', fold: 'step-title' }[next];
    $(heading).focus({ preventScroll: true });
  }
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-go]')) {
  b.addEventListener('click', () => setPhase(b.dataset.go as Phase));
}
window.addEventListener('hashchange', () => setPhase(phaseFromHash()));

// --------------------------------------------------------------- print -----

$('print').onclick = () => window.print();
window.addEventListener('beforeprint', () => { $('step-list').closest('details')!.open = true; });

// --------------------------------------------------------------- theme -----

const THEME_KEY = 'wrap-bench:theme';

function applyTheme(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
  const btn = $('theme');
  btn.setAttribute('aria-pressed', String(theme === 'dark'));
  scene.setTheme(getComputedStyle(document.documentElement).getPropertyValue('--stage').trim(), theme === 'dark');
}

function initTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  applyTheme(current);
  $('theme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
    applyTheme(next);
  };
  // Follow the system setting until the person picks one themselves.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    try { if (localStorage.getItem(THEME_KEY)) return; } catch { /* ignore */ }
    applyTheme(e.matches ? 'dark' : 'light');
  });
}

// -------------------------------------------------------------- player -----

const STEP_SECONDS = 2.2;

const player = {
  step: 1,
  t: 1,
  playing: false, // "Play all": keeps going through the steps
  running: false, // animating the current step
  hold: 0,
  speed: 1,
  goto(step: number, settled = false) {
    if (!plan) return;
    const n = plan.model.steps.length;
    this.step = Math.max(1, Math.min(n, step));
    this.t = settled ? 1 : 0;
    this.running = !settled;
    const def = plan.model.steps[this.step - 1];
    scene.show(this.step, this.t);
    if (def.view) scene.setView(def.view, false, this.step);
    renderStepText();
  },
  next() { if (plan && this.step < plan.model.steps.length) this.goto(this.step + 1); },
  prev() { if (this.step > 1) this.goto(this.step - 1); },
  replay() { this.goto(this.step); },
  togglePlay() {
    this.playing = !this.playing;
    if (this.playing && plan && this.step >= plan.model.steps.length && this.t >= 1) this.goto(1);
    else if (this.playing && !this.running) this.next();
    syncButtons();
  },
};

scene.onFrame = (dt) => {
  if (!plan) return;
  if (player.running) {
    player.t = Math.min(1, player.t + (dt * player.speed) / STEP_SECONDS);
    scene.show(player.step, player.t);
    if (player.t >= 1) { player.running = false; player.hold = 0; syncButtons(); }
  } else {
    scene.refresh();
    if (player.playing) {
      player.hold += dt;
      if (player.hold > 1.2 / player.speed) {
        if (player.step < plan.model.steps.length) player.next();
        else { player.playing = false; syncButtons(); }
      }
    }
  }
};

function buildStepUI() {
  if (!plan) return;
  const steps = plan.model.steps;
  $('progress').replaceChildren(...steps.map((s, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.title = `${i + 1}. ${s.title}`;
    b.setAttribute('aria-label', `Step ${i + 1}: ${s.title}`);
    b.onclick = () => { player.playing = false; player.goto(i + 1); };
    li.appendChild(b);
    return li;
  }));
  $('step-list').replaceChildren(...steps.map((s, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.title;
    b.onclick = () => { player.playing = false; setPhase('fold'); player.goto(i + 1); };
    const p = document.createElement('div');
    p.textContent = s.text;
    li.append(b, p);
    return li;
  }));
}

function renderStepText() {
  if (!plan) return;
  const n = plan.model.steps.length;
  const s = plan.model.steps[player.step - 1];
  $('step-count').textContent = `Step ${player.step} of ${n}`;
  $('step-title').textContent = s.title;
  $('step-text').textContent = s.text;
  const tip = $('step-tip');
  tip.hidden = !s.tip;
  tip.textContent = s.tip ?? '';
  [...$('progress').querySelectorAll('button')].forEach((b, i) => {
    b.classList.toggle('done', i + 1 < player.step);
    b.classList.toggle('now', i + 1 === player.step);
    if (i + 1 === player.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  syncButtons();
}

function syncButtons() {
  if (!plan) return;
  const n = plan.model.steps.length;
  $<HTMLButtonElement>('prev').disabled = player.step <= 1;
  $<HTMLButtonElement>('next').disabled = player.step >= n;
  const play = $<HTMLButtonElement>('play');
  play.setAttribute('aria-pressed', String(player.playing));
  play.textContent = player.playing ? 'Pause' : 'Play all';
}

$('next').onclick = () => { player.playing = false; player.next(); syncButtons(); };
$('prev').onclick = () => { player.playing = false; player.prev(); syncButtons(); };
$('replay').onclick = () => { player.playing = false; player.replay(); syncButtons(); };
$('play').onclick = () => player.togglePlay();
const speed = $<HTMLInputElement>('speed');
speed.oninput = () => { player.speed = parseFloat(speed.value); };
for (const b of document.querySelectorAll<HTMLButtonElement>('.view-buttons button')) {
  b.onclick = () => scene.setView(b.dataset.view as 'iso' | 'top' | 'end', false, player.step);
}
document.addEventListener('keydown', (e) => {
  if (phase !== 'fold') return;
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowRight') { player.playing = false; player.next(); }
  else if (e.key === 'ArrowLeft') { player.playing = false; player.prev(); }
  else if (e.key.toLowerCase() === 'r') { player.replay(); }
  else if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); player.togglePlay(); }
  else return;
  syncButtons();
});

buildInputs();
renderSummaries();
initTheme();
setPhase(phaseFromHash(), false);
replan(true);
// Expose for debugging and automated screenshots.
(window as unknown as { wrapsmith: unknown }).wrapsmith = { state, player, scene, update: () => replan(false) };
