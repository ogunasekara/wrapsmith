/**
 * Small 2D polygon toolkit. All paper geometry is described in "sheet
 * coordinates": the flat sheet lies in the world XZ plane, so a Vec2 (x, z)
 * maps to the 3D point (x, 0, z) before any folding.
 */
export type Vec2 = readonly [number, number];
export type Poly = Vec2[];

export const v2 = (x: number, z: number): Vec2 => [x, z];
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];
export const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: Vec2) => Math.hypot(a[0], a[1]);
export const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const rotate = (a: Vec2, ang: number): Vec2 => {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [a[0] * c - a[1] * s, a[0] * s + a[1] * c];
};

export function rect(x0: number, z0: number, x1: number, z1: number): Poly {
  return [v2(x0, z0), v2(x1, z0), v2(x1, z1), v2(x0, z1)];
}

/** Signed area (positive when counter-clockwise in the x/z plane). */
export function area(p: Poly): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += cross(p[i], p[(i + 1) % p.length]);
  return s / 2;
}

export function centroid(p: Poly): Vec2 {
  const a = area(p);
  if (Math.abs(a) < 1e-9) {
    let x = 0, z = 0;
    for (const q of p) { x += q[0]; z += q[1]; }
    return [x / p.length, z / p.length];
  }
  let cx = 0, cz = 0;
  for (let i = 0; i < p.length; i++) {
    const a0 = p[i], a1 = p[(i + 1) % p.length];
    const c = cross(a0, a1);
    cx += (a0[0] + a1[0]) * c;
    cz += (a0[1] + a1[1]) * c;
  }
  return [cx / (6 * a), cz / (6 * a)];
}

export function bounds(polys: Poly[]) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of polys) for (const q of p) {
    x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]);
    x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]);
  }
  return { x0, z0, x1, z1, w: x1 - x0, h: z1 - z0 };
}

/**
 * A half-plane: points p with dot(n, p) <= c are "inside".
 * Build them with `halfPlane(a, b)` = the region to the LEFT of the directed
 * line a→b (counter-clockwise side).
 */
export interface HalfPlane { n: Vec2; c: number }

export function halfPlane(a: Vec2, b: Vec2): HalfPlane {
  const d = sub(b, a);
  const n: Vec2 = [d[1], -d[0]]; // right-hand normal; left side is dot(n,p) <= dot(n,a)
  return { n, c: dot(n, a) };
}

/** Half-plane of points where p[axis] <= value (axis 0 = x, 1 = z). */
export const below = (axis: 0 | 1, value: number): HalfPlane =>
  ({ n: axis === 0 ? [1, 0] : [0, 1], c: value });
/** Half-plane of points where p[axis] >= value. */
export const above = (axis: 0 | 1, value: number): HalfPlane =>
  ({ n: axis === 0 ? [-1, 0] : [0, -1], c: -value });

/** Sutherland–Hodgman clip of a convex or concave polygon against one half-plane. */
export function clip(poly: Poly, hp: HalfPlane): Poly {
  const out: Vec2[] = [];
  const EPS = 1e-9;
  const val = (p: Vec2) => dot(hp.n, p) - hp.c;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const va = val(a), vb = val(b);
    const ina = va <= EPS, inb = vb <= EPS;
    if (ina) out.push(a);
    if (ina !== inb) {
      const t = va / (va - vb);
      out.push(lerp2(a, b, t));
    }
  }
  return dedupe(out);
}

export function clipAll(poly: Poly, hps: HalfPlane[]): Poly {
  let p = poly;
  for (const h of hps) {
    if (p.length < 3) return [];
    p = clip(p, h);
  }
  return p.length >= 3 && Math.abs(area(p)) > 1e-6 ? p : [];
}

function dedupe(p: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const q of p) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last[0] - q[0]) > 1e-9 || Math.abs(last[1] - q[1]) > 1e-9) out.push(q);
  }
  if (out.length > 1) {
    const f = out[0], l = out[out.length - 1];
    if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) out.pop();
  }
  return out;
}

/** Ensure counter-clockwise orientation. */
export function ccw(p: Poly): Poly {
  return area(p) < 0 ? [...p].reverse() : p;
}

/** Mirror a point across the line through a and b. */
export function reflect(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const d = sub(b, a);
  const t = dot(sub(p, a), d) / dot(d, d);
  const foot = add(a, scale(d, t));
  return sub(scale(foot, 2), p);
}
