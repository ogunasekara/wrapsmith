import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { assemblyMatrix, panelMatrices, stepStates } from '../src/fold/kinematics';
import { STYLES, styleById } from '../src/styles';
import type { WrapOptions, WrapPlan } from '../src/styles/types';

const baseOptions: WrapOptions = {
  unit: 'cm', rollWidth: 76, tape: 'regular', hem: false, hemWidth: 1.5, overlap: 2.5,
  ribbon: false, bow: 'medium', directional: false, patternUp: 'along', extra: {},
};

function plan(style: string, dims: { length: number; width: number; height: number }, o: Partial<WrapOptions> = {}): WrapPlan {
  return styleById(style).plan({ shape: 'box', dims, options: { ...baseOptions, ...o } });
}

/** Distance from p to the surface of the box [−sx/2,sx/2]×[0,sy]×[−sz/2,sz/2]. */
function surfaceDistance(p: Vector3, sx: number, sy: number, sz: number) {
  const dx = Math.abs(p.x) - sx / 2;
  const dy = Math.abs(p.y - sy / 2) - sy / 2;
  const dz = Math.abs(p.z) - sz / 2;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
  const inside = Math.min(Math.max(dx, dy, dz), 0);
  return outside + Math.abs(inside);
}

function finalOffSurface(p: WrapPlan, skip: (id: string) => boolean = () => false) {
  const states = stepStates(p.model);
  const last = states[states.length - 1];
  const mats = panelMatrices(p.model, last.angles);
  const A = assemblyMatrix(last.assembly, p.object.sy / 2);
  const bad: string[] = [];
  for (const panel of p.model.panels) {
    if (skip(panel.id)) continue;
    const m = A.clone().multiply(mats.get(panel.id)!);
    for (const [x, z] of panel.poly) {
      const v = new Vector3(x, 0, z).applyMatrix4(m);
      const d = surfaceDistance(v, p.object.sx, p.object.sy, p.object.sz);
      if (d > 0.05) bad.push(`${panel.id} (${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}) off by ${d.toFixed(2)}`);
    }
  }
  return bad;
}

const boxes = [
  { length: 30, width: 20, height: 8 },
  { length: 12, width: 12, height: 12 },
  { length: 40, width: 10, height: 5 },
  { length: 25, width: 18, height: 15 },
];

describe('finished wraps hug the box', () => {
  for (const dims of boxes) {
    it(`classic ${JSON.stringify(dims)}`, () => {
      expect(finalOffSurface(plan('classic', dims, { rollWidth: 200 }))).toEqual([]);
      expect(finalOffSurface(plan('classic', dims, { rollWidth: 200, hem: true, tape: 'double' }))).toEqual([]);
    });
    it(`diagonal ${JSON.stringify(dims)}`, () => {
      expect(finalOffSurface(plan('diagonal', dims, { rollWidth: 300 }))).toEqual([]);
    });
    it(`pleated ${JSON.stringify(dims)}`, () => {
      expect(finalOffSurface(plan('pleated', dims, { rollWidth: 300, extra: { pleatCount: 4, pleatSpacing: 2, pleatDepth: 1 } }))).toEqual([]);
    });
    it(`furoshiki ${JSON.stringify(dims)} (except knot tails)`, () => {
      const p = plan('furoshiki', dims, { rollWidth: 300 });
      const tails = new Set([p.model.steps.at(-1)!.moves.map((m) => m.panel)].flat());
      // Tail descendants also stand up.
      const isTail = (id: string) => {
        let cur = p.model.panels.find((q) => q.id === id);
        while (cur) {
          if (tails.has(cur.id)) return true;
          cur = p.model.panels.find((q) => q.id === cur!.parent);
        }
        return false;
      };
      // Cloth gathers at the corners rather than folding crisply, so the
      // corner fins are allowed to bunch; everything else must lie flat.
      expect(finalOffSurface(p, (id) => isTail(id) || id.startsWith('fin'))).toEqual([]);
    });
  }
});

describe('sizes', () => {
  it('classic sheet matches the textbook formula', () => {
    // A 60 cm roll only fits the tube-along-the-length layout:
    // girth 2(20+8)+2.5 = 58.5 across; length 30 + 2·(8/2 + 1.6) = 41.2 cut off the roll.
    const p = plan('classic', { length: 30, width: 20, height: 8 }, { rollWidth: 60 });
    expect(p.ok).toBe(true);
    expect(p.across).toBeCloseTo(58.5, 5);
    expect(p.along).toBeCloseTo(41.2, 5);
  });

  it('classic prefers the shortest cut off a wide roll', () => {
    // On a wide roll the tube runs along the width: 20 + 11.2 = 31.2 cut, 2(30+8)+2.5 = 78.5 across.
    const p = plan('classic', { length: 30, width: 20, height: 8 }, { rollWidth: 200 });
    expect(p.along).toBeCloseTo(31.2, 5);
    expect(p.across).toBeCloseTo(78.5, 5);
  });

  it('reports when the roll is too narrow', () => {
    const p = plan('classic', { length: 80, width: 60, height: 40 }, { rollWidth: 50 });
    expect(p.ok).toBe(false);
    expect(p.errors[0]).toMatch(/roll/);
  });

  it('every style produces steps and a sheet for a normal box', () => {
    for (const s of STYLES) {
      const p = s.plan({ shape: 'box', dims: { length: 20, width: 15, height: 6 }, options: { ...baseOptions, rollWidth: 300, ribbon: true } });
      expect(p.model.steps.length).toBeGreaterThan(3);
      expect(p.sheet.length).toBeGreaterThan(2);
    }
  });
});
