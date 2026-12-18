import { FoldBuilder } from '../fold/builder';
import type { Move, StepDef } from '../fold/types';
import { add, clipAll, dot, rect, scale, sub, type HalfPlane, type Poly, type Vec2, above, below } from '../geometry/poly';
import { fmt, type Unit } from '../units';
import { bestFit, creasesFrom, crossTieRibbon, cutInfo, patternWarnings, rectFits, sizeErrors, spread, tapeSummary } from './common';
import type { PlanInput, WrapOptions, WrapPlan } from './types';

/**
 * The "tube" family: paper rolled around the gift's girth with a seam on the
 * bottom, then the two open ends finished. Classic folds the ends flat with
 * triangle tucks; pillow ends curl them into soft rounded lips.
 *
 * Scene axes: the tube runs along X (length a), the girth wraps around Y/Z
 * (width w along Z, height h along Y). The gift sits upside down on the
 * paper so the seam ends up underneath after the final flip.
 */
export type EndStyle = 'folded' | 'pillow';

interface TubeDims {
  a: number; w: number; h: number;
  /** Paper beyond each end. */
  d: number;
  /** Paper past the sides onto the top, per side. */
  t1: number; t2: number;
  hem: number;
}

const TAPE_W = 1.9; // standard ¾" tape

/** Half-plane helpers expressed around a corner point K. */
function hp(n: Vec2, K: Vec2): HalfPlane { return { n, c: dot(n, K) }; }

/**
 * Split an end flap at a corner where a side flap folds in. Points nearer the
 * side strip than the crease (e > s) form the triangle that tucks under.
 * dirAway points out past the end; dirInto points from the side strip into this strip.
 */
function cornerSplit(region: Poly, K: Vec2, dirAway: Vec2, dirInto: Vec2, limit: HalfPlane | null) {
  const nTri = sub(dirInto, dirAway); // dot(p-K, dirInto - dirAway) < 0  → triangle
  const tri = clipAll(region, limit ? [hp(nTri, K), limit] : [hp(nTri, K)]);
  const rest: HalfPlane = hp(scale(nTri, -1), K);
  const crease: [Vec2, Vec2] = [K, add(K, scale(add(dirAway, dirInto), 10))];
  return { tri, rest, crease };
}

export function planTube(input: PlanInput, ends: EndStyle): WrapPlan {
  const o = input.options;
  const { length: L, width: W, height: H } = input.dims;
  const hem = o.hem ? o.hemWidth : 0;
  const endLip = ends === 'folded' ? Math.min(2.5, H * 0.2) : 0;

  // Two candidate orientations: the tube runs along the length or the width.
  const cands = [
    { a: L, w: W, axisName: 'length' as const },
    { a: W, w: L, axisName: 'width' as const },
  ].map((c) => {
    const h = H;
    const d = ends === 'folded' ? h / 2 + endLip : h * 0.75;
    const t = c.w / 2 + o.overlap / 2;
    const dims: TubeDims = { a: c.a, w: c.w, h, d, t1: t, t2: t, hem };
    const x0 = -c.a / 2 - d, x1 = c.a / 2 + d;
    const z0 = -c.w / 2 - h - t - hem, z1 = c.w / 2 + h + t;
    // Pattern should read front-to-back on the finished top: the shorter top
    // direction. If the tube axis is the long side that is the girth (z).
    const patternAxis: 'x' | 'z' = c.a >= c.w ? 'z' : 'x';
    const fits = rectFits(x0, z0, x1, z1, o, patternAxis);
    return fits.map((fit) => ({ fit, dims, c, bounds: [x0, z0, x1, z1] as const }));
  }).flat();

  const best = bestFit(cands);
  const { dims, fit } = best;
  const [x0, z0, x1, z1] = best.bounds;
  const model = buildTubeModel(dims, o, ends);
  const { cutLength, trimAcross } = cutInfo(fit, o.unit);

  const u = o.unit;
  const otherName = best.c.axisName === 'length' ? 'width' : 'length';
  const warnings = [...patternWarnings(fit, o)];
  if (ends === 'folded' && dims.d > dims.w / 2) {
    warnings.push('This box is taller than it is wide, so the end folds will overlap a lot. They still close, just with more layers.');
  }

  return {
    ok: fit.fits,
    errors: sizeErrors(fit, o),
    warnings,
    notes: ends === 'pillow'
      ? ['Pillow ends work best with thinner paper. Shape the curves with your fingers; don\'t crease them.']
      : ['Crease every fold with your thumbnail. Sharp creases make the ends look neat.'],
    material: 'paper',
    sheet: rect(x0, z0, x1, z1),
    planFrame: fit.planFrame,
    across: fit.across,
    along: fit.along,
    cutLength,
    trimAcross,
    object: { sx: dims.a, sy: dims.h, sz: dims.w, startsUpsideDown: true },
    orientation: `The paper wraps around the ${otherName} and height; the ends are the ${fmt(dims.w, u)} × ${fmt(dims.h, u)} faces.`,
    footprint: rect(-dims.a / 2, -dims.w / 2, dims.a / 2, dims.w / 2),
    placement:
      `Place the box upside down. Leave ${fmt(dims.d, u)} of paper past each end and ` +
      (hem
        ? `${fmt(dims.h + dims.t1, u)} on one long side, ${fmt(dims.h + dims.t2 + hem, u)} on the other (the hem side).`
        : `${fmt(dims.h + dims.t1, u)} on each long side.`),
    model,
    creases: creasesFrom(model),
    marks: [],
    decorations: o.ribbon ? { ribbon: { revealStep: 'ribbon' } } : {},
    ribbonLength: o.ribbon ? crossTieRibbon(dims.a, dims.h, dims.w, o.bow) : null,
    tapeSummary: tapeSummary(model, o),
  };
}

function buildTubeModel(D: TubeDims, o: WrapOptions, ends: EndStyle) {
  const { a, w, h, d, t1, t2, hem } = D;
  const u: Unit = o.unit;
  const b = new FoldBuilder();
  const A = a / 2;

  // Girth strips (z ranges).
  const zS1: [number, number] = [w / 2, w / 2 + h];
  const zT1: [number, number] = [w / 2 + h, w / 2 + h + t1];
  const zS2: [number, number] = [-w / 2 - h, -w / 2];
  const zT2: [number, number] = [-w / 2 - h - t2, -w / 2 - h];
  const zHem: [number, number] = [zT2[0] - hem, zT2[0]];
  const edge = zT2[0]; // the visible seam edge (hem fold or raw cut)

  b.panel('bottom', rect(-A, -w / 2, A, w / 2), { layer: 0 });
  b.panel('side+', rect(-A, zS1[0], A, zS1[1]), { parent: 'bottom', hinge: [[-A, zS1[0]], [A, zS1[0]]], layer: 0, group: 'wrap1' });
  b.panel('top+', rect(-A, zT1[0], A, zT1[1]), { parent: 'side+', hinge: [[-A, zT1[0]], [A, zT1[0]]], layer: 0, group: 'wrap1' });
  b.panel('side-', rect(-A, zS2[0], A, zS2[1]), { parent: 'bottom', hinge: [[-A, zS2[1]], [A, zS2[1]]], layer: 0, group: 'wrap2' });
  b.panel('top-', rect(-A, zT2[0], A, zT2[1]), { parent: 'side-', hinge: [[-A, zT2[1]], [A, zT2[1]]], layer: 1, group: 'wrap2' });
  if (hem > 0) b.panel('hem', rect(-A, zHem[0], A, zHem[1]), { parent: 'top-', hinge: [[-A, edge], [A, edge]], layer: 0.5, group: 'hem' });

  // Ends.
  const endIds: Record<string, { sides: string[]; tris: string[]; tops: string[]; bottom: string[]; hemEnds: string[]; tapeAt: string; X: number }> = {};
  for (const sgn of [1, -1] as const) {
    const X = sgn * A;
    const tag = sgn > 0 ? 'R' : 'L';
    const ids = { sides: [] as string[], tris: [] as string[], tops: [] as string[], bottom: [] as string[], hemEnds: [] as string[], tapeAt: '', X };
    endIds[tag] = ids;
    const xr = (e0: number, e1: number): [number, number] => (sgn > 0 ? [X + e0, X + e1] : [X - e1, X - e0]);
    const endRect = (z: [number, number], e0 = 0, e1 = d) => { const [xa, xb] = xr(e0, e1); return rect(xa, z[0], xb, z[1]); };
    const hingeAt = (z: [number, number], e = 0): [Vec2, Vec2] => [[X + sgn * e, z[0]], [X + sgn * e, z[1]]];
    const away: Vec2 = [sgn, 0];

    if (ends === 'folded') {
      // Side flaps fold straight in.
      for (const [sid, z] of [['side+', zS1], ['side-', zS2]] as const) {
        const id = `${sid}@${tag}`;
        b.panel(id, endRect(z), { parent: sid, hinge: hingeAt(z), layer: 0 });
        ids.sides.push(id);
      }
      // Bottom flap: trapezoid with a triangle tuck at each corner.
      const bRegion = endRect([-w / 2, w / 2]);
      const c1 = cornerSplit(bRegion, [X, w / 2], away, [0, -1], above(1, 0));
      const c2 = cornerSplit(bRegion, [X, -w / 2], away, [0, 1], below(1, 0));
      const bTrap = clipAll(bRegion, [c1.rest, c2.rest]);
      const bId = `bottom@${tag}`;
      b.panel(bId, bTrap, { parent: 'bottom', hinge: hingeAt([-w / 2, w / 2]), layer: 3 });
      ids.bottom.push(bId);
      for (const [i, c] of [c1, c2].entries()) {
        const id = `bottom@${tag}.tri${i}`;
        if (b.panel(id, c.tri, { parent: bId, hinge: c.crease, layer: 2.7 })) ids.tris.push(id);
      }
      // Top flaps (one per seam half), each with one tuck on its side corner.
      const tops: [string, [number, number], Vec2, Vec2, number][] = [
        ['top+', zT1, [X, zT1[0]], [0, 1], 2],
        ['top-', zT2, [X, zT2[1]], [0, -1], 2.5],
      ];
      for (const [tid, z, K, into, layer] of tops) {
        const region = endRect(z);
        const c = cornerSplit(region, K, away, into, null);
        const trap = clipAll(region, [c.rest]);
        const id = `${tid}@${tag}`;
        b.panel(id, trap, { parent: tid, hinge: hingeAt(z), layer });
        ids.tops.push(id);
        const triId = `${id}.tri`;
        if (b.panel(triId, c.tri, { parent: id, hinge: c.crease, layer: 1 })) ids.tris.push(triId);
      }
      if (hem > 0) {
        const id = `hem@${tag}`;
        b.panel(id, endRect(zHem), { parent: `top-@${tag}`, hinge: [[X, edge], [X + sgn * d, edge]], layer: 2.25 });
        ids.hemEnds.push(id);
      }
      ids.tapeAt = bId;
    } else {
      // Pillow ends: each end flap is a chain of thin slats so it can curl.
      const chain = (base: string, z: [number, number], n: number, layer: number, list: string[]) => {
        let parent = base;
        for (let i = 0; i < n; i++) {
          const id = `${base}@${tag}.${i}`;
          b.panel(id, endRect(z, (d * i) / n, (d * (i + 1)) / n), { parent, hinge: hingeAt(z, (d * i) / n), layer: layer + i * 0.02 });
          list.push(id);
          parent = id;
        }
      };
      chain('side+', zS1, 5, 0, ids.sides);
      chain('side-', zS2, 5, 0, ids.sides);
      chain('top+', zT1, 6, 1.5, ids.tops);
      chain('top-', zT2, 6, 1.8, ids.tops);
      chain('bottom', [-w / 2, w / 2], 6, 2.5, ids.bottom);
      if (hem > 0) {
        for (let i = 0; i < 6; i++) {
          const id = `hem@${tag}.${i}`;
          b.panel(id, endRect(zHem, (d * i) / 6, (d * (i + 1)) / 6), {
            parent: `top-@${tag}.${i}`,
            hinge: [[X + (sgn * d * i) / 6, edge], [X + (sgn * d * (i + 1)) / 6, edge]],
            layer: 1.7,
          });
          ids.hemEnds.push(id);
        }
      }
      ids.tapeAt = ids.bottom[ids.bottom.length - 1];
    }
  }

  // ---- Steps -------------------------------------------------------------
  const M = FoldBuilder.moves;
  const steps: StepDef[] = [];
  steps.push({
    title: 'Place the gift',
    text: `Lay the paper pattern side down. Put the box upside down in the middle, its ${fmt(a, u)} side running along the marked line, with ${fmt(d, u)} of paper past each end.`,
    tip: 'Upside down means the seam ends up on the bottom.',
    moves: [],
    view: 'top',
  });
  if (hem > 0) {
    steps.push({
      title: 'Fold the hem',
      text: `Fold ${fmt(hem, u)} of the edge on the far side over onto the plain side and crease it. This gives the seam a clean folded edge.`,
      moves: [...M(['hem'], 180), ...M([...endIds.R.hemEnds, ...endIds.L.hemEnds], 180)],
      view: 'iso',
    });
  }
  steps.push({
    title: 'Wrap the first side',
    text: 'Bring the plain-edged side up against the box and over the top. Pull it snug and crease along the box edges.',
    moves: [...M(['side+'], 90, 0, 0.55), ...M(['top+'], 90, 0.45, 1)],
    view: 'iso',
  });
  const seamStep = steps.length + 1;
  steps.push({
    title: 'Wrap the second side and tape the seam',
    text: o.tape === 'double'
      ? `Put a strip of double-sided tape along the ${hem ? 'folded hem' : 'edge'} on the plain side, then bring this side up and over so it overlaps the first by about ${fmt(o.overlap, u)}. Press the seam down.`
      : `Bring this side up and over so it overlaps the first by about ${fmt(o.overlap, u)}. Tape across the seam in the marked spots.`,
    moves: [...M(['side-'], 90, 0, 0.55), ...M(['top-'], 90, 0.45, 1)],
    view: 'iso',
  });

  const endSteps = (tag: 'R' | 'L', label: string) => {
    const ids = endIds[tag];
    const res: StepDef[] = [];
    if (ends === 'folded') {
      res.push({
        title: `${label}: push the sides in`,
        text: 'Press the two side flaps flat against the end of the box. The top and bottom flaps fold into triangles at the corners; crease those.',
        moves: [...M(ids.sides, 90), ...M(ids.tris, 180)],
        view: 'end',
      });
      res.push({
        title: `${label}: fold the top flap down`,
        text: 'Fold the top flap down over the end and crease it along the box edge.',
        moves: M(ids.tops, 90),
        view: 'end',
      });
      res.push({
        title: `${label}: fold the bottom flap up and tape`,
        text: o.tape === 'double'
          ? 'Put a strip of double-sided tape near the tip of the bottom flap, on the plain side. Fold the flap up and press it on.'
          : 'Fold the bottom flap up over the top flap and tape across its edge.',
        moves: M(ids.bottom, 90),
        view: 'end',
      });
    } else {
      const sideMoves: Move[] = ids.sides.map((id) => ({ panel: id, angle: 30 }));
      res.push({
        title: `${label}: tuck the sides in`,
        text: 'Pinch the two side flaps inward with a soft curve, without creasing.',
        moves: sideMoves,
        view: 'end',
      });
      res.push({
        title: `${label}: curl the top down`,
        text: 'Curve the top flap down over the end so it bulges a little, like a pillow.',
        moves: ids.tops.filter((id) => !id.startsWith('hem')).map((id) => ({ panel: id, angle: 20 })),
        view: 'end',
      });
      res.push({
        title: `${label}: curl the bottom up and close`,
        text: o.tape === 'double'
          ? 'Put a short strip of double-sided tape on the plain side of the bottom flap\'s edge. Curl it up to meet the top flap and press gently.'
          : 'Curl the bottom flap up to meet the top flap and hold it with one piece of tape across the join.',
        moves: ids.bottom.map((id) => ({ panel: id, angle: 20 })),
        view: 'end',
      });
    }
    return res;
  };

  const rightStart = steps.length + 1;
  steps.push(...endSteps('R', 'First end'));
  steps.push({
    title: 'Turn the gift around',
    text: 'Turn the gift so the open end faces you.',
    moves: [],
    assembly: { rotY: 180 },
    view: 'end',
  });
  const leftStart = steps.length + 1;
  steps.push(...endSteps('L', 'Second end'));
  steps.push({
    title: 'Flip it over',
    text: 'Turn the gift right side up. The seam and the box\'s top are now where they belong.',
    moves: [],
    assembly: { rotX: 180, rotY: 180 },
    view: 'iso',
  });
  if (o.ribbon) {
    steps.push({ title: 'Tie the ribbon', text: 'Wrap the ribbon around both ways, cross it on top and tie a bow.', moves: [], view: 'iso', reveal: ['ribbon'] });
  }
  for (const s of steps) b.step(s);

  // ---- Tape --------------------------------------------------------------
  if (o.tape === 'regular') {
    spread(-A, A, 15, Math.min(3, A * 0.3)).forEach((xc, i) =>
      b.tape({ id: `seam${i}`, panel: 'top-', poly: rect(xc - TAPE_W / 2, edge - 2.5, xc + TAPE_W / 2, edge + 2.5), kind: 'regular', step: seamStep }));
  } else if (hem > 0) {
    b.tape({ id: 'seam', panel: 'hem', poly: rect(-A + 1, edge - Math.min(hem, TAPE_W), A - 1, edge), kind: 'double', step: seamStep });
  } else {
    b.tape({ id: 'seam', panel: 'top-', poly: rect(-A + 1, edge, A - 1, edge + TAPE_W), kind: 'double', step: seamStep });
  }
  for (const [tag, start] of [['R', rightStart], ['L', leftStart]] as const) {
    const ids = endIds[tag];
    const X = ids.X, sgn = Math.sign(X) || 1;
    const step = start + 2;
    if (ends === 'folded') {
      const e = Math.min(d, (w / 2) * 0.9);
      const halfW = Math.max(1, Math.min(w / 2 - e - 0.3, 4));
      if (o.tape === 'regular') {
        b.tape({ id: `end${tag}`, panel: ids.tapeAt, poly: rectX(X, sgn, e - 2.5, e + 2.5, -TAPE_W / 2, TAPE_W / 2), kind: 'regular', step });
      } else {
        b.tape({ id: `end${tag}`, panel: ids.tapeAt, poly: rectX(X, sgn, e - TAPE_W - 0.2, e - 0.2, -halfW, halfW), kind: 'double', step });
      }
    } else {
      if (o.tape === 'regular') {
        b.tape({ id: `end${tag}`, panel: ids.tapeAt, poly: rectX(X, sgn, d - 2.5, d + 2.5, -TAPE_W / 2, TAPE_W / 2), kind: 'regular', step });
      } else {
        const halfW = Math.min(4, w / 3);
        b.tape({ id: `end${tag}`, panel: ids.tapeAt, poly: rectX(X, sgn, d - TAPE_W - 0.2, d - 0.2, -halfW, halfW), kind: 'double', step });
      }
    }
  }
  return b.build();
}

/** Rectangle measured outward from an end plane X (e = distance past the end). */
function rectX(X: number, sgn: number, e0: number, e1: number, z0: number, z1: number): Poly {
  const xa = X + sgn * e0, xb = X + sgn * e1;
  return rect(Math.min(xa, xb), z0, Math.max(xa, xb), z1);
}
