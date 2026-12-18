import type { Poly, Vec2 } from '../geometry/poly';
import type { Crease, FoldModel } from '../fold/types';
import type { ShapeDims } from '../shapes/types';
import type { Unit } from '../units';

export type BowSize = 'small' | 'medium' | 'large';

export interface WrapOptions {
  unit: Unit;
  /** Roll width in cm. */
  rollWidth: number;
  tape: 'regular' | 'double';
  hem: boolean;
  /** Width of the folded hem in cm. */
  hemWidth: number;
  /** How far the long seam overlaps, in cm. */
  overlap: number;
  ribbon: boolean;
  bow: BowSize;
  directional: boolean;
  /** Which way the pattern's "up" runs on the roll. */
  patternUp: 'along' | 'across';
  /** Style-specific settings keyed by StyleOption.key (values in cm or counts). */
  extra: Record<string, number>;
}

export interface StyleOption {
  key: string;
  label: string;
  kind: 'length' | 'count';
  /** Default in cm for lengths. */
  default: number;
  min: number;
  max: number;
  hint?: string;
}

export interface PlanMessage { text: string }

export interface WrapPlan {
  ok: boolean;
  /** Problems that make the plan unusable as-is (e.g. roll too narrow). */
  errors: string[];
  warnings: string[];
  /** Style tips worth knowing before starting. */
  notes: string[];
  material: 'paper' | 'cloth-or-paper';

  /** Sheet outline in sheet/world coordinates (box-centred). */
  sheet: Poly;
  /**
   * Mapping from world sheet coordinates to the flat cut plan, where x runs
   * across the roll (0..across) and y runs along it (0..along).
   */
  planFrame: { origin: Vec2; ux: Vec2; uy: Vec2 };
  /** Exact sheet size in cm before rounding. */
  across: number;
  along: number;
  /** How much to cut off the roll (rounded up for the chosen unit). */
  cutLength: number;
  /** Whether the sheet needs the full roll width trimmed down. */
  trimAcross: number | null;

  /** Gift in scene axes: x = sx, y = height, z = sz. */
  object: { sx: number; sy: number; sz: number; startsUpsideDown: boolean };
  /** Human description of how the gift dimensions map to the scene. */
  orientation: string;
  /** Box footprint outline on the sheet (for the cut plan). */
  footprint: Poly;
  placement: string;

  model: FoldModel;
  creases: Crease[];
  /** Extra marks for the cut plan (e.g. pleat lines). */
  marks: { a: Vec2; b: Vec2; label?: string }[];
  /** Decorations the renderer can show. */
  decorations: {
    ribbon?: { revealStep: string };
    knot?: { height: number; revealStep: string };
  };
  ribbonLength: number | null;
  tapeSummary: string;
}

export interface PlanInput {
  shape: string;
  dims: ShapeDims;
  options: WrapOptions;
}

export interface WrapStyle {
  id: string;
  label: string;
  /** One line describing the look. */
  blurb: string;
  supports: string[];
  /** Small inline SVG path data used for the style picker icon (24×24 box). */
  icon: string;
  options?: StyleOption[];
  /**
   * Parked: the style still plans and is still tested, but the UI does not
   * offer it. See "Parked styles" in the README before un-hiding one.
   */
  hidden?: boolean;
  plan(input: PlanInput): WrapPlan;
}
