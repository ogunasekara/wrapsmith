import { bounds, centroid, type Poly, type Vec2 } from '../geometry/poly';
import { toPlan } from '../styles/common';
import type { WrapOptions, WrapPlan } from '../styles/types';
import { CM_PER_IN, fmt, fmtCut } from '../units';

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

const pts = (p: Poly) => p.map((q) => `${q[0].toFixed(2)},${q[1].toFixed(2)}`).join(' ');

/**
 * Draws the flat sheet as it lies on the mat (viewed from above, plain side
 * up): the roll above, the cut line below, the gift's footprint, crease
 * lines, tape spots and dimensions.
 */
export function renderCutPlan(fig: HTMLElement, plan: WrapPlan, o: WrapOptions) {
  fig.replaceChildren();
  const P = (p: Vec2) => toPlan(plan.planFrame, p);
  const across = plan.across, along = plan.along;
  const roll = Math.max(o.rollWidth, across);
  const size = Math.max(roll, along);
  const fs = size * 0.032; // font size in cm-space
  const pad = fs * 3.2;
  const rollBand = fs * 2.2;
  const vb = { x: -pad, y: -pad - rollBand, w: roll + pad * 2, h: along + pad * 2 + rollBand + fs * 1.2 };

  const svg = el('svg', { viewBox: `${vb.x} ${vb.y} ${vb.w} ${vb.h}`, role: 'img' }, fig);
  const title = el('title', {}, svg);
  title.textContent = `Cutting plan: a ${fmtCut(across, o.unit)} by ${fmtCut(along, o.unit)} sheet.`;

  const defs = el('defs', {}, svg);
  const hatch = el('pattern', { id: 'hatch', width: fs * 0.7, height: fs * 0.7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  el('rect', { width: fs * 0.7, height: fs * 0.7, fill: 'rgba(247,247,242,0.10)' }, hatch);
  el('line', { x1: 0, y1: 0, x2: 0, y2: fs * 0.7, stroke: 'rgba(247,247,242,0.35)', 'stroke-width': fs * 0.12 }, hatch);

  // Grid in the user's unit: 1″ / 6″ or 5 cm / 10 cm.
  const minor = o.unit === 'in' ? CM_PER_IN : 5;
  const major = o.unit === 'in' ? CM_PER_IN * 6 : 10;
  const grid = el('g', { stroke: 'rgba(236,235,230,0.10)', 'stroke-width': fs * 0.04 }, svg);
  for (let x = 0; x <= vb.x + vb.w; x += minor) el('line', { x1: x, y1: vb.y, x2: x, y2: vb.y + vb.h, 'stroke-opacity': Math.abs(x % major) < 1e-6 ? 2 : 1 }, grid);
  for (let y = 0; y <= vb.y + vb.h; y += minor) el('line', { x1: vb.x, y1: y, x2: vb.x + vb.w, y2: y, 'stroke-opacity': Math.abs(y % major) < 1e-6 ? 2 : 1 }, grid);

  // The roll, above the sheet.
  el('rect', { x: 0, y: -rollBand, width: roll, height: rollBand * 0.82, rx: fs * 0.4, fill: '#dcdbd5', stroke: '#a9a8b4', 'stroke-width': fs * 0.06 }, svg);
  const rl = el('text', { x: roll / 2, y: -rollBand * 0.38, 'font-size': fs * 0.9, 'text-anchor': 'middle', fill: '#3d3d52', 'font-weight': 600 }, svg);
  rl.textContent = `Roll, ${fmt(o.rollWidth, o.unit)} wide`;

  // Leftover width of the roll that gets trimmed off.
  if (roll > across + 0.3) {
    el('rect', { x: across, y: 0, width: roll - across, height: along, fill: 'url(#hatch)' }, svg);
    const t = el('text', { x: across + (roll - across) / 2, y: along / 2, 'font-size': fs * 0.8, 'text-anchor': 'middle', fill: '#ecebe6', transform: `rotate(-90 ${across + (roll - across) / 2} ${along / 2})` }, svg);
    t.textContent = (roll - across) > fs * 2 ? 'trim off' : '';
  }

  // Cut piece outline (what comes off the roll) and the sheet shape inside it.
  el('rect', { x: 0, y: 0, width: across, height: along, fill: 'url(#hatch)', stroke: 'rgba(247,247,242,0.5)', 'stroke-width': fs * 0.05 }, svg);
  const sheet = plan.sheet.map(P);
  el('polygon', { points: pts(sheet), fill: '#f7f7f2', stroke: '#16161d', 'stroke-width': fs * 0.06, filter: '' }, svg);

  // Creases.
  const creases = el('g', { 'stroke-width': fs * 0.07, fill: 'none', 'stroke-linecap': 'round' }, svg);
  const clipId = 'sheet-clip';
  const cp = el('clipPath', { id: clipId }, defs);
  el('polygon', { points: pts(sheet) }, cp);
  creases.setAttribute('clip-path', `url(#${clipId})`);
  for (const c of plan.creases) {
    const a = P(c.a), b = P(c.b);
    el('line', {
      x1: a[0], y1: a[1], x2: b[0], y2: b[1],
      stroke: c.kind === 'valley' ? '#5b5a66' : '#c8323c',
      'stroke-dasharray': c.kind === 'valley' ? `${fs * 0.5} ${fs * 0.35}` : `${fs * 0.12} ${fs * 0.3}`,
      'stroke-opacity': 0.75,
    }, creases);
  }
  for (const m of plan.marks) {
    const a = P(m.a), b = P(m.b);
    el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#c8323c', 'stroke-width': fs * 0.09, 'stroke-dasharray': `${fs * 0.12} ${fs * 0.3}` }, creases);
  }

  // Gift footprint.
  const fp = plan.footprint.map(P);
  el('polygon', { points: pts(fp), fill: 'rgba(196,154,108,0.35)', stroke: '#8a6a45', 'stroke-width': fs * 0.09, 'stroke-dasharray': `${fs * 0.4} ${fs * 0.25}` }, svg);
  const fc = centroid(fp);
  const fpBounds = bounds([fp]);
  const label = el('text', { x: fc[0], y: fc[1], 'font-size': Math.min(fs, fpBounds.w * 0.14), 'text-anchor': 'middle', 'dominant-baseline': 'middle', fill: '#5a4128', 'font-weight': 700 }, svg);
  label.textContent = plan.object.startsUpsideDown ? 'box, upside down' : 'box';

  // Tape.
  for (const t of plan.model.tapes) {
    el('polygon', {
      points: pts(t.poly.map(P)),
      fill: t.kind === 'regular' ? '#cfe9f5' : '#d9a93f',
      stroke: t.kind === 'regular' ? '#3b8fb5' : '#a06d00',
      'stroke-width': fs * 0.05,
      opacity: 0.95,
    }, svg);
  }

  // Pattern direction.
  if (o.directional) {
    const cx = across - fs * 2, cy = fs * 2.2;
    const g = el('g', { transform: `translate(${cx} ${cy}) rotate(${o.patternUp === 'along' ? 0 : -90})` }, svg);
    el('path', { d: `M0 ${-fs * 1.2} L${fs * 0.7} 0 L${fs * 0.25} 0 L${fs * 0.25} ${fs * 1.2} L${-fs * 0.25} ${fs * 1.2} L${-fs * 0.25} 0 L${-fs * 0.7} 0 Z`, fill: '#24324a' }, g);
    const t = el('text', { x: cx, y: cy + fs * 2.2, 'font-size': fs * 0.75, 'text-anchor': 'middle', fill: '#24324a' }, svg);
    t.textContent = 'pattern up';
  }

  // Dimensions.
  const dimG = el('g', { stroke: '#ecebe6', 'stroke-width': fs * 0.06, fill: '#ecebe6' }, svg);
  const yDim = along + fs * 1.6;
  el('line', { x1: 0, y1: yDim, x2: across, y2: yDim }, dimG);
  el('line', { x1: 0, y1: yDim - fs * 0.5, x2: 0, y2: yDim + fs * 0.5 }, dimG);
  el('line', { x1: across, y1: yDim - fs * 0.5, x2: across, y2: yDim + fs * 0.5 }, dimG);
  const tw = el('text', { x: across / 2, y: yDim + fs * 1.3, 'font-size': fs * 1.05, 'text-anchor': 'middle', stroke: 'none', 'font-weight': 700 }, dimG);
  tw.textContent = fmtCut(across, o.unit);
  const xDim = -fs * 1.6;
  el('line', { x1: xDim, y1: 0, x2: xDim, y2: along }, dimG);
  el('line', { x1: xDim - fs * 0.5, y1: 0, x2: xDim + fs * 0.5, y2: 0 }, dimG);
  el('line', { x1: xDim - fs * 0.5, y1: along, x2: xDim + fs * 0.5, y2: along }, dimG);
  const th = el('text', { x: xDim - fs * 0.6, y: along / 2, 'font-size': fs * 1.05, 'text-anchor': 'middle', stroke: 'none', 'font-weight': 700, transform: `rotate(-90 ${xDim - fs * 0.6} ${along / 2})` }, dimG);
  th.textContent = fmtCut(along, o.unit);

  // Cut line under the sheet.
  el('line', { x1: -pad * 0.4, y1: along, x2: roll + pad * 0.4, y2: along, stroke: '#d9a93f', 'stroke-width': fs * 0.09, 'stroke-dasharray': `${fs * 0.6} ${fs * 0.3}` }, svg);
  const sc = el('text', { x: roll + pad * 0.1, y: along - fs * 0.45, 'font-size': fs * 0.85, 'text-anchor': 'end', fill: '#d9a93f', 'font-weight': 700 }, svg);
  sc.textContent = '✂ cut';

  // Legend.
  const cap = document.createElement('figcaption');
  const tapeKinds = new Set(plan.model.tapes.map((t) => t.kind));
  cap.innerHTML = [
    '<span><i></i>fold toward the plain side</span>',
    plan.creases.some((c) => c.kind === 'mountain') || plan.marks.length ? '<span><i class="m"></i>fold toward the pattern</span>' : '',
    '<span><i class="b"></i>gift</span>',
    tapeKinds.has('regular') ? '<span><i class="t"></i>tape</span>' : '',
    tapeKinds.has('double') ? '<span><i class="d"></i>double-sided tape (plain side)</span>' : '',
  ].join('');
  fig.appendChild(cap);
}
