import type { Poly, Vec2 } from '../geometry/poly';
import { stepStates } from '../fold/kinematics';
import type { Crease, FoldModel } from '../fold/types';
import { fmt, fmtCut, roundCut, type Unit } from '../units';
import type { BowSize, WrapOptions, WrapPlan } from './types';

export const BOW_ALLOWANCE: Record<BowSize, number> = { small: 45, medium: 70, large: 100 };

/** Ribbon for a classic cross tie (both directions around) plus the bow. */
export function crossTieRibbon(sx: number, sy: number, sz: number, bow: BowSize): number {
  return 2 * (sx + sy) + 2 * (sz + sy) + BOW_ALLOWANCE[bow] + 5;
}

export interface SheetFit {
  across: number;
  along: number;
  planFrame: WrapPlan['planFrame'];
  fits: boolean;
  /** Pattern "up" lines up with the requested world axis. */
  patternOk: boolean;
}

/**
 * Two ways to take an axis-aligned rectangle off a roll: world X across the
 * roll, or world Z across the roll. Both frames are proper rotations so the
 * plan is never mirrored relative to the 3D view from above.
 */
export function rectFits(x0: number, z0: number, x1: number, z1: number, o: WrapOptions, patternAxis?: 'x' | 'z'): SheetFit[] {
  const w = x1 - x0, h = z1 - z0;
  const res: SheetFit[] = [];
  // Option A: world x across the roll; plan y = world z.
  res.push({
    across: w, along: h,
    planFrame: { origin: [x0, z0], ux: [1, 0], uy: [0, 1] },
    fits: w <= o.rollWidth + 1e-6,
    patternOk: !o.directional || !patternAxis || (o.patternUp === 'along' ? patternAxis === 'z' : patternAxis === 'x'),
  });
  // Option B: world z across the roll; plan y runs toward -x.
  res.push({
    across: h, along: w,
    planFrame: { origin: [x1, z0], ux: [0, 1], uy: [-1, 0] },
    fits: h <= o.rollWidth + 1e-6,
    patternOk: !o.directional || !patternAxis || (o.patternUp === 'along' ? patternAxis === 'x' : patternAxis === 'z'),
  });
  return res;
}

/** Rank candidate sheet fits: fits first, then pattern, then shortest cut, then area. */
export function bestFit<T extends { fit: SheetFit }>(cands: T[]): T {
  const score = (c: T) =>
    (c.fit.fits ? 0 : 1e9) + (c.fit.patternOk ? 0 : 1e7) + c.fit.along * 100 + (c.fit.across * c.fit.along) / 1000;
  return [...cands].sort((a, b) => score(a) - score(b))[0];
}

export function toPlan(frame: WrapPlan['planFrame'], p: Vec2): Vec2 {
  const dx = p[0] - frame.origin[0], dz = p[1] - frame.origin[1];
  return [dx * frame.ux[0] + dz * frame.ux[1], dx * frame.uy[0] + dz * frame.uy[1]];
}

/** Crease marks derived from the hinges and the direction they finally fold. */
export function creasesFrom(model: FoldModel): Crease[] {
  const states = stepStates(model);
  const final = states[states.length - 1].angles;
  const out: Crease[] = [];
  for (const p of model.panels) {
    if (!p.hinge) continue;
    const a = final.get(p.id) ?? 0;
    if (Math.abs(a) < 1) continue;
    // The crease is the part of the hinge line the panel actually touches.
    const [h0, h1] = p.hinge;
    const dx = h1[0] - h0[0], dz = h1[1] - h0[1];
    const L = Math.hypot(dx, dz) || 1;
    let tMin = Infinity, tMax = -Infinity;
    for (const q of p.poly) {
      const rx = q[0] - h0[0], rz = q[1] - h0[1];
      if (Math.abs(rx * dz - rz * dx) / L > 1e-3) continue; // not on the line
      const t = (rx * dx + rz * dz) / (L * L);
      tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
    }
    if (!(tMax > tMin)) continue;
    const at = (t: number): Vec2 => [h0[0] + dx * t, h0[1] + dz * t];
    out.push({ a: at(tMin), b: at(tMax), kind: a > 0 ? 'valley' : 'mountain' });
  }
  return out;
}

export function sizeErrors(fit: SheetFit, o: WrapOptions, what = 'sheet'): string[] {
  if (fit.fits) return [];
  return [
    `Your roll is ${fmt(o.rollWidth, o.unit)} wide, but this ${what} needs ${fmtCut(fit.across, o.unit)} across. ` +
      `Use a wider roll, or tape two pieces together along the hidden bottom.`,
  ];
}

export function patternWarnings(fit: SheetFit, o: WrapOptions): string[] {
  if (!o.directional || fit.patternOk) return [];
  return ['The pattern can\'t run upright on the top with this roll width; it will run sideways. Use a wider roll if that matters.'];
}

export function cutInfo(fit: SheetFit, unit: Unit) {
  const cutLength = roundCut(fit.along, unit);
  const trimAcross = fit.fits ? roundCut(fit.across, unit) : null;
  return { cutLength, trimAcross };
}

export function tapeSummary(model: FoldModel, o: WrapOptions): string {
  const n = model.tapes.length;
  if (!n) return 'No tape needed';
  if (o.tape === 'double') return `${n} strip${n > 1 ? 's' : ''} of double-sided tape`;
  return `${n} piece${n > 1 ? 's' : ''} of tape, about ${fmt(5, o.unit)} each`;
}

/** Evenly spaced positions along [from, to] with at most `gap` between, inset by `inset`. */
export function spread(from: number, to: number, gap: number, inset: number): number[] {
  const a = from + inset, b = to - inset;
  if (b <= a) return [(from + to) / 2];
  const n = Math.max(2, Math.ceil((b - a) / gap) + 1);
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export type { Poly };
