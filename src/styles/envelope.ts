import { FoldBuilder } from '../fold/builder';
import type { Move, StepDef } from '../fold/types';
import { clipAll, rect, type HalfPlane, type Poly, type Vec2, above, below } from '../geometry/poly';
import { fmt, fmtCut, type Unit } from '../units';
import { creasesFrom, crossTieRibbon, tapeSummary } from './common';
import type { PlanInput, WrapOptions, WrapPlan } from './types';

/**
 * The diagonal family. The gift sits in the middle of a square sheet turned
 * 45°, so each sheet corner points at one face of the gift. Corners along X
 * fold up and over first; corners along Z either fold over too (diagonal,
 * pleated) or rise up to be tied (furoshiki).
 *
 * At each vertical box edge the spare paper rises with the first side as a
 * "fin". When the second side comes up the fin is pressed flat against the
 * box underneath it, the same tuck you make on the ends of a classic wrap.
 */
export interface EnvelopeConfig {
  mode: 'flap' | 'tie';
  /** Paper past the centre for the over-folded corners (cm). */
  margin: number;
  /** Extra length on the ±z corners for tying (furoshiki). */
  tieTail?: number;
  pleats?: { count: number; spacing: number; depth: number };
  label: { place: string; material: 'paper' | 'cloth-or-paper' };
}

const TAPE_W = 1.9;

export function planEnvelope(input: PlanInput, cfg: EnvelopeConfig): WrapPlan {
  const o = input.options;
  const { length: L, width: W, height: H } = input.dims;
  const P = cfg.pleats ? 2 * cfg.pleats.depth * cfg.pleats.count : 0;
  const tail = cfg.tieTail ?? 0;

  const need = (sx: number, sz: number) =>
    cfg.mode === 'tie'
      ? Math.max(sx + H + cfg.margin, sz + H + tail)
      : Math.max(sx + H, sz + H + P) + cfg.margin;
  // Two orientations; prefer the smaller sheet, and on a tie let the ±z
  // corners (the last, most visible flap) cross the shorter way.
  const opts = [
    { sx: Math.max(L, W), sz: Math.min(L, W) },
    { sx: Math.min(L, W), sz: Math.max(L, W) },
  ].map((c) => ({ ...c, R: need(c.sx, c.sz) }));
  opts.sort((a, b) => a.R - b.R + (Math.abs(a.R - b.R) < 1e-6 ? b.sx - a.sx : 0));
  const { sx, sz, R } = opts[0];

  const side = R * Math.SQRT2;
  const fits = side <= o.rollWidth + 1e-6;
  // Paper flaps only need to reach the far edge of the top; anything longer
  // would wrap on round the box, so those corner tips are trimmed off.
  // (Cloth can't be trimmed, so ties keep the full square.)
  const trims: HalfPlane[] = cfg.mode === 'flap'
    ? [below(0, sx / 2 + H + sx), above(0, -(sx / 2 + H + sx)), below(1, sz / 2 + H + sz + P), above(1, -(sz / 2 + H + sz))]
    : [];
  const sheetPoly = clipAll([[R, 0], [0, R], [-R, 0], [0, -R]], trims);
  const model = buildEnvelope({ sx, sz, h: H, R, trims }, cfg, o);
  const u = o.unit;
  const c = Math.SQRT1_2;
  const isCloth = cfg.mode === 'tie';

  const errors: string[] = [];
  if (!fits) {
    errors.push(
      isCloth
        ? `A square this big (${fmtCut(side, u)}) won't come off your ${fmt(o.rollWidth, u)} roll. Use a furoshiki cloth or scarf at least ${fmtCut(side, u)} square instead.`
        : `This wrap needs a ${fmtCut(side, u)} square, wider than your ${fmt(o.rollWidth, u)} roll. Try the classic wrap or a wider roll.`,
    );
  }
  const warnings: string[] = [];
  if (o.directional && !isCloth) warnings.push('On a diagonal wrap the pattern runs at 45° on top. Non-directional patterns look best.');

  return {
    ok: fits,
    errors,
    warnings,
    notes: isCloth
      ? [`Standard furoshiki sizes: 45, 50, 70, 90, 104 cm. Pick one at least ${fmtCut(side, u)} square.`, 'Thin paper (tissue, washi, kraft) also knots well. Stiff wrapping paper tears.']
      : ['Keep the box turned exactly 45° to the paper edges, or the corners won\'t meet in the middle.'],
    material: cfg.label.material,
    sheet: sheetPoly,
    planFrame: { origin: [0, -R], ux: [c, c], uy: [-c, c] },
    across: side,
    along: side,
    cutLength: roundUp(side, u),
    trimAcross: fits ? roundUp(side, u) : null,
    object: { sx, sy: H, sz, startsUpsideDown: false },
    orientation: `The ${fmt(sx, u)} sides face the left and right corners.`,
    footprint: rect(-sx / 2, -sz / 2, sx / 2, sz / 2),
    placement:
      `${cfg.label.place} Each long-side face should be ${fmt(R - sz / 2, u)} from its corner, ` +
      `and each short-side face ${fmt(R - sx / 2, u)} from its corner.`,
    model,
    creases: creasesFrom(model),
    marks: pleatMarks(cfg, { sz, h: H, R }),
    decorations: isCloth
      ? { knot: { height: H, revealStep: 'knot' } }
      : o.ribbon ? { ribbon: { revealStep: 'ribbon' } } : {},
    ribbonLength: !isCloth && o.ribbon ? crossTieRibbon(sx, H, sz, o.bow) : null,
    tapeSummary: isCloth ? 'No tape: the knot holds it' : tapeSummary(model, o),
  };
}

function roundUp(cm: number, unit: Unit) {
  return unit === 'in' ? (Math.ceil(cm / 2.54 * 4 - 1e-6) / 4) * 2.54 : Math.ceil(cm * 2 - 1e-6) / 2;
}

/** Pleat fold lines in sheet coordinates (for the cut plan). */
function pleatMarks(cfg: EnvelopeConfig, g: { sz: number; h: number; R: number }) {
  if (!cfg.pleats) return [];
  const z0 = g.sz / 2 + g.h;
  return pleatLines(cfg.pleats, g.sz).flatMap(([ak, bk], k) => {
    const za = z0 + ak, zb = z0 + bk;
    const wa = Math.max(0, g.R - za), wb = Math.max(0, g.R - zb);
    return [
      { a: [-wa, za] as Vec2, b: [wa, za] as Vec2, label: k === 0 ? 'pleat' : undefined },
      { a: [-wb, zb] as Vec2, b: [wb, zb] as Vec2 },
    ];
  });
}

/**
 * Sheet distances (from the flap's fold line) of each pleat's two creases.
 * Visible ridges are `spacing` apart and centred on the top.
 */
export function pleatLines(p: { count: number; spacing: number; depth: number }, topDepth: number): [number, number][] {
  const span = (p.count - 1) * p.spacing;
  const r0 = Math.max(p.depth + 0.5, (topDepth - span) / 2);
  const out: [number, number][] = [];
  for (let k = 0; k < p.count; k++) {
    const a = r0 + k * p.spacing + 2 * p.depth * k;
    out.push([a, a + p.depth]);
  }
  return out;
}

interface Geo { sx: number; sz: number; h: number; R: number; trims: HalfPlane[] }

function buildEnvelope(g: Geo, cfg: EnvelopeConfig, o: WrapOptions) {
  const { sx, sz, h, R } = g;
  const hx = sx / 2, hz = sz / 2;
  const BIG = R * 3;
  const u = o.unit;
  const b = new FoldBuilder();
  const sheet: HalfPlane[] = [
    { n: [1, 1], c: R }, { n: [1, -1], c: R }, { n: [-1, 1], c: R }, { n: [-1, -1], c: R }, ...g.trims,
  ];
  const cut = (p: Poly, extra: HalfPlane[] = []) => clipAll(p, [...sheet, ...extra]);

  b.panel('bottom', rect(-hx, -hz, hx, hz), { layer: 0 });
  // Flap angles chosen while building segments (pleats fold ±180, tails tilt up).
  const topAngles = new Map<string, number>();

  // Layer plan (outward from the gift): fins under the z-bands, x-flaps on
  // the top first, then the far z flap, then the near (last) one.
  const topLayer: Record<string, number> = { '-x': 0, '+x': 0.4, '-z': 1.6, '+z': 2.8 };


  // --- Faces -------------------------------------------------------------
  const faces = [
    { key: '-x', axis: 0 as const, s: -1 },
    { key: '+x', axis: 0 as const, s: 1 },
    { key: '-z', axis: 1 as const, s: -1 },
    { key: '+z', axis: 1 as const, s: 1 },
  ];
  const ids: Record<string, { band: string; top: string[]; tail?: string; farDown: string[]; tip: string }> = {};
  for (const f of faces) {
    const half = f.axis === 0 ? hx : hz;
    const other = f.axis === 0 ? hz : hx;
    const e0 = f.s * half, e1 = f.s * (half + h);
    const span = (a: number, bb: number): Poly =>
      f.axis === 0 ? rect(Math.min(a, bb), -other, Math.max(a, bb), other) : rect(-other, Math.min(a, bb), other, Math.max(a, bb));
    const line = (at: number): [Vec2, Vec2] => (f.axis === 0 ? [[at, -other], [at, other]] : [[-other, at], [other, at]]);
    const bandId = `band${f.key}`;
    b.panel(bandId, cut(span(e0, e1)), { parent: 'bottom', hinge: line(e0), layer: f.axis === 0 ? 0 : 0.8, group: f.key });
    const entry = { band: bandId, top: [] as string[], farDown: [] as string[], tip: '', tail: undefined as string | undefined };
    ids[f.key] = entry;

    // Top flap, possibly pleated, possibly running past the far edge.
    const topDepth = 2 * half;
    const isTie = cfg.mode === 'tie' && f.axis === 1;
    const breaks: { at: number; angle: number; kind: 'pleatA' | 'pleatB' | 'far' | 'farBottom' | 'tail' }[] = [];
    if (cfg.pleats && f.key === '+z') {
      for (const [a, c] of pleatLines(cfg.pleats, topDepth)) {
        breaks.push({ at: a, angle: 180, kind: 'pleatA' }, { at: c, angle: -180, kind: 'pleatB' });
      }
    }
    const pleatExtra = cfg.pleats && f.key === '+z' ? 2 * cfg.pleats.depth * cfg.pleats.count : 0;
    if (isTie) {
      breaks.push({ at: half, angle: -80, kind: 'tail' });
    } else {
      breaks.push({ at: topDepth + pleatExtra, angle: 90, kind: 'far' });
      breaks.push({ at: topDepth + pleatExtra + h, angle: 90, kind: 'farBottom' });
    }
    breaks.sort((p, q) => p.at - q.at);
    let parent = bandId;
    let start = 0;
    let hingeAt = e1;
    let idx = 0;
    const flapLayer = topLayer[f.key];
    let pleatLayer = flapLayer;
    let lastId = '';
    const segs = [...breaks.map((br) => br.at), Infinity];
    for (let i = 0; i < segs.length; i++) {
      const endD = segs[i];
      const from = e1 + f.s * start, to = e1 + f.s * Math.min(endD, BIG);
      const poly = cut(span(from, to));
      const id = `top${f.key}.${idx++}`;
      const br = i === 0 ? null : breaks[i - 1];
      const angle = i === 0 ? 90 : br!.angle;
      let layer = flapLayer;
      if (br?.kind === 'pleatA') { pleatLayer -= 0.05; layer = pleatLayer; }
      else if (br?.kind === 'pleatB') { pleatLayer -= 0.05; layer = pleatLayer; }
      else if (br) layer = pleatLayer;
      if (b.panel(id, poly, { parent, hinge: line(hingeAt), layer, group: f.key, bead: br?.kind === 'pleatA' })) {
        if (br?.kind === 'far' || br?.kind === 'farBottom') entry.farDown.push(id);
        else if (br?.kind === 'tail') entry.tail = id;
        else entry.top.push(id);
        topAngles.set(id, angle);
        parent = id;
        lastId = id;
      } else break;
      start = endD;
      hingeAt = e1 + f.s * endD;
      if (!Number.isFinite(endD)) break;
    }
    entry.tip = lastId;
  }

  // --- Corner fins ---------------------------------------------------------
  const corners: { cx: number; cz: number; a: string[]; b: string[]; aTop: string[]; bTop: string[] }[] = [];
  for (const cxs of [-1, 1]) for (const czs of [-1, 1]) {
    const K: Vec2 = [cxs * hx, czs * hz];
    const quad = cut(rect(cxs > 0 ? K[0] : -BIG, czs > 0 ? K[1] : -BIG, cxs > 0 ? BIG : K[0], czs > 0 ? BIG : K[1]));
    if (!quad.length) continue;
    // ex = cxs*(x-Kx), ez = czs*(z-Kz). A-half: ex > ez  ⇔  dot((-cxs, czs), p) < -cxs*Kx + czs*Kz
    const aHalf: HalfPlane = { n: [-cxs, czs], c: -cxs * K[0] + czs * K[1] };
    const bHalf: HalfPlane = { n: [cxs, -czs], c: cxs * K[0] - czs * K[1] };
    const xLow: HalfPlane = cxs > 0 ? below(0, K[0] + h) : above(0, K[0] - h);
    const xHigh: HalfPlane = cxs > 0 ? above(0, K[0] + h) : below(0, K[0] - h);
    const zLow: HalfPlane = czs > 0 ? below(1, K[1] + h) : above(1, K[1] - h);
    const zHigh: HalfPlane = czs > 0 ? above(1, K[1] + h) : below(1, K[1] - h);
    const tag = `${cxs > 0 ? '+' : '-'}${czs > 0 ? '+' : '-'}`;
    const xKey = cxs > 0 ? '+x' : '-x', zKey = czs > 0 ? '+z' : '-z';
    const rec = { cx: cxs, cz: czs, a: [] as string[], b: [] as string[], aTop: [] as string[], bTop: [] as string[] };
    const farX = K[0] + cxs * 10, farZ = K[1] + czs * 10;
    /**
     * A fin's top part folds across the top toward the far side. On long,
     * narrow boxes it can run past the far edge, so it is split there (and
     * again past the far face) and keeps folding down instead of floating.
     */
    const finTop = (id: string, region: Poly, parent: string, axis: 0 | 1, dir: number, startAt: number, layer: number, list: string[]) => {
      const line = (v: number): [Vec2, Vec2] => (axis === 0 ? [[v, K[1]], [v, farZ]] : [[K[0], v], [farX, v]]);
      const beyond = (v: number) => (dir > 0 ? above(axis, v) : below(axis, v));
      const within = (v: number) => (dir > 0 ? below(axis, v) : above(axis, v));
      // Cloth can't be cut to shape; any excess past the far edge is simply
      // tucked under, so the model stops at the far edge.
      const cuts = cfg.mode === 'tie' ? [startAt + dir * sz] : [startAt + dir * sz, startAt + dir * (sz + h), Infinity];
      let prev = startAt, par = parent;
      cuts.forEach((at, i) => {
        const piece = clipAll(region, Number.isFinite(at) ? [beyond(prev), within(at)] : [beyond(prev)]);
        const pid = i === 0 ? id : `${id}.${i}`;
        if (piece.length && b.panel(pid, piece, { parent: par, hinge: line(prev), layer, group: zKey })) {
          list.push(pid);
          par = pid;
        }
        prev = at;
      });
    };
    if (b.panel(`fin${tag}.a`, clipAll(quad, [aHalf, xLow]), { parent: ids[xKey].band, hinge: [K, [K[0] + cxs * h, K[1]]], layer: 0, group: zKey })) {
      rec.a.push(`fin${tag}.a`);
      finTop(`fin${tag}.aTop`, clipAll(quad, [aHalf, xHigh]), `fin${tag}.a`, 0, cxs, K[0] + cxs * h, topLayer[zKey] - 0.3, rec.aTop);
    }
    if (b.panel(`fin${tag}.b`, clipAll(quad, [bHalf, zLow]), { parent: ids[zKey].band, hinge: [K, [K[0], K[1] + czs * h]], layer: 0.4, group: zKey })) {
      rec.b.push(`fin${tag}.b`);
      finTop(`fin${tag}.bTop`, clipAll(quad, [bHalf, zHigh]), `fin${tag}.b`, 1, czs, K[1] + czs * h, topLayer[zKey] - 0.15, rec.bTop);
    }
    corners.push(rec);
  }

  // --- Steps -------------------------------------------------------------
  const steps: StepDef[] = [];
  const isCloth = cfg.mode === 'tie';
  steps.push({
    title: isCloth ? 'Lay out the cloth' : 'Place the gift',
    text: isCloth
      ? 'Spread the cloth wrong side up. Set the box right side up in the middle, turned so each side faces a corner.'
      : 'Lay the paper pattern side down. Set the box right side up in the middle, turned 45° so each side faces a corner.',
    moves: [],
    view: 'top',
  });
  if (cfg.pleats) {
    const pl = pleatLines(cfg.pleats, sz);
    const fromCorner = R - (hz + h) - pl[pl.length - 1][1];
    steps.push({
      title: 'Fold the pleats',
      text:
        `Work on the near corner. Starting ${fmt(R - (hz + h) - pl[0][0], u)} in from its tip, fold the paper back over itself ` +
        `${fmt(cfg.pleats.depth, u)} deep and forward again to make a pleat. Make ${cfg.pleats.count} pleats, ${fmt(cfg.pleats.spacing, u)} apart, ` +
        `all parallel to the box's near side. The last one ends about ${fmt(Math.max(0, fromCorner), u)} from the tip.`,
      tip: 'Clip the pleats with binder clips or a dab of glue so they stay put while you wrap.',
      moves: ids['+z'].top.slice(1).map((id) => ({ panel: id, angle: topAngles.get(id)! })),
      view: 'iso',
    });
  }

  const fold = (key: string): Move[] => {
    const e = ids[key];
    const mv: Move[] = [
      { panel: e.band, angle: 90, t0: 0, t1: 0.5 },
      ...(e.top[0] ? [{ panel: e.top[0], angle: 90, t0: 0.45, t1: 0.9 }] : []),
      ...e.farDown.map((id) => ({ panel: id, angle: 90, t0: 0.8, t1: 1 })),
    ];
    return mv;
  };
  const finsWithX = (cx: number): Move[] =>
    corners.filter((c) => c.cx === cx).flatMap((c) => c.b.map((id) => ({ panel: id, angle: 90, t0: 0, t1: 0.5 })));
  const finsFlat = (cz: number): Move[] =>
    corners.filter((c) => c.cz === cz).flatMap((c) => [
      ...c.b.map((id) => ({ panel: id, angle: 180, t0: 0, t1: 0.4 })),
      ...c.a.map((id) => ({ panel: id, angle: 90, t0: 0, t1: 0.4 })),
      ...c.aTop.map((id) => ({ panel: id, angle: 90, t0: 0.45, t1: 0.85 })),
      ...c.bTop.map((id) => ({ panel: id, angle: -90, t0: 0.45, t1: 0.85 })),
    ]);

  steps.push({
    title: 'Fold the left corner over',
    text: 'Bring the left corner up the side of the box and over the top. Crease along the box edges. The spare paper at each end stands up as a fin. Leave the fins for now.',
    moves: [...fold('-x'), ...finsWithX(-1)],
    view: 'iso',
  });
  steps.push({
    title: 'Fold the right corner over',
    text: 'Do the same with the right corner. It overlaps the first on top.',
    moves: [...fold('+x'), ...finsWithX(1)],
    view: 'iso',
  });

  if (!isCloth) {
    steps.push({
      title: 'Fold the far corner over',
      text: 'Press the two back fins flat against the box, folding them along their diagonal. Then bring the far corner up over them and onto the top.',
      moves: [...fold('-z'), ...finsFlat(-1)],
      view: 'isoBack',
    });
    steps.push({
      title: cfg.pleats ? 'Bring the pleated corner over and tape' : 'Fold the near corner over and tape',
      text: (o.tape === 'double'
        ? 'Put a strip of double-sided tape on the plain side near the tip. '
        : '') +
        'Press the front fins flat the same way, then bring the near corner up and over the top' +
        (o.tape === 'double' ? ' and press the tip down.' : '. Tape the tip down.'),
      moves: [...fold('+z'), ...finsFlat(1)],
      view: 'iso',
    });
    if (o.ribbon) steps.push({ title: 'Tie the ribbon', text: 'Wrap the ribbon around both ways, cross it on top and tie a bow.', moves: [], view: 'iso', reveal: ['ribbon'] });
  } else {
    steps.push({
      title: 'Bring up the two loose corners',
      text: 'Lift the near and far corners up the sides and over to the middle. Tuck the spare cloth at each end neatly under them.',
      moves: [...fold('-z'), ...fold('+z'), ...finsFlat(-1), ...finsFlat(1)],
      view: 'iso',
    });
    steps.push({
      title: 'Tie a square knot',
      text: 'Tie the two corners right over left, then left over right, so the knot sits flat. Fan out the ends.',
      moves: [ids['-z'].tail, ids['+z'].tail].filter((x): x is string => !!x).map((panel) => ({ panel, angle: -90, t0: 0, t1: 0.5 })),
      view: 'iso',
      reveal: ['knot'],
      // The tails and the loose fold tops all gather into the knot.
      hide: [ids['-z'].tail, ids['+z'].tail, ...corners.flatMap((c) => c.bTop)].filter((x): x is string => !!x),
    });
  }
  for (const s of steps) b.step(s);

  // --- Tape ----------------------------------------------------------------
  if (!isCloth) {
    const tipPanel = ids['+z'].tip;
    const step = b.nextStep - 1 - (o.ribbon ? 1 : 0);
    // The tip may have been trimmed flat, so measure from the paper's real edge.
    const tipZ = Math.max(...(b.get(tipPanel)?.poly.map((q) => q[1]) ?? [R]));
    if (o.tape === 'regular') {
      b.tape({ id: 'tip', panel: tipPanel, poly: rect(-TAPE_W / 2, tipZ - 3, TAPE_W / 2, tipZ + 2), kind: 'regular', step });
    } else {
      b.tape({ id: 'tip', panel: tipPanel, poly: rect(-1.6, tipZ - 2 - TAPE_W, 1.6, tipZ - 2), kind: 'double', step });
    }
  }
  return b.build();
}
