import type { Poly, Vec2 } from '../geometry/poly';

/**
 * A rigid piece of paper. Panels form a tree: each non-root panel hangs off
 * its parent along a hinge line, and folding is a rotation about that hinge.
 *
 * Angle sign convention (applies everywhere): a positive angle folds the
 * panel toward the paper's INNER (plain/white) side, i.e. toward the gift.
 * Negative folds toward the patterned side. Hinge direction is normalised by
 * the builder so styles never have to think about axis orientation.
 */
export interface Panel {
  id: string;
  /** Outline in flat sheet coordinates (x, z). */
  poly: Poly;
  parent: string | null;
  /** Hinge line in sheet coordinates, on the shared edge with the parent. */
  hinge?: [Vec2, Vec2];
  /**
   * Stacking order away from the gift surface in the finished wrap. Used to
   * nudge overlapping panels apart so they render cleanly.
   */
  layer: number;
  /** Optional group name: panels in a group highlight together. */
  group?: string;
  /** Draw a rounded ridge along the hinge (makes flat 180° folds like pleats visible). */
  bead?: boolean;
}

export interface Move {
  panel: string;
  /** Target angle in degrees at the end of this step. */
  angle: number;
  /** Portion of the step's duration this move occupies (0..1). */
  t0?: number;
  t1?: number;
}

export type ViewPreset = 'iso' | 'front' | 'end' | 'top' | 'side' | 'flat' | 'isoBack' | 'low';

export interface AssemblyPose {
  /** Rotation of the whole gift + paper about the world X axis (degrees). */
  rotX: number;
  /** Rotation about world Y (degrees) — for turning the gift to show another face. */
  rotY: number;
}

export interface StepDef {
  title: string;
  /** Plain-language instruction. May contain measurements already formatted. */
  text: string;
  tip?: string;
  moves: Move[];
  view?: ViewPreset;
  assembly?: Partial<AssemblyPose>;
  /** Extra decorations (ribbon, knot…) that become visible at this step. */
  reveal?: string[];
  /** Panels that disappear (fade out) during the second half of this step, e.g. cloth gathered into a knot. */
  hide?: string[];
}

export interface Tape {
  id: string;
  panel: string;
  /** Strip outline in sheet coordinates (may extend past the panel edge). */
  poly: Poly;
  kind: 'regular' | 'double';
  /** Step index (1-based, matching StepDef order) at which the tape appears. */
  step: number;
  /** Double-sided tape lives on the outside of the panel it sticks to, before the next layer lands. */
  note?: string;
}

/** A dashed line drawn on the cut plan (crease guidance). */
export interface Crease {
  a: Vec2;
  b: Vec2;
  /** valley = fold toward the plain side (the usual), mountain = toward the pattern. */
  kind: 'valley' | 'mountain';
}

export interface FoldModel {
  panels: Panel[];
  steps: StepDef[];
  tapes: Tape[];
}
