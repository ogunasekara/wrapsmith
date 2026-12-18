import { centroid, cross, sub, type Poly, type Vec2 } from '../geometry/poly';
import type { FoldModel, Move, Panel, StepDef, Tape } from './types';

export interface PanelOpts {
  parent?: string | null;
  hinge?: [Vec2, Vec2];
  layer?: number;
  group?: string;
  bead?: boolean;
}

/**
 * Builds a FoldModel. Styles describe panels and steps; the builder
 * normalises hinge directions and keeps ids unique.
 */
export class FoldBuilder {
  private panels = new Map<string, Panel>();
  private order: string[] = [];
  private steps: StepDef[] = [];
  private tapes: Tape[] = [];

  has(id: string) { return this.panels.has(id); }
  get(id: string) { return this.panels.get(id); }

  /** Adds a panel; silently skips empty polygons (returns false). */
  panel(id: string, poly: Poly, opts: PanelOpts = {}): boolean {
    if (poly.length < 3) return false;
    if (this.panels.has(id)) throw new Error(`duplicate panel ${id}`);
    const parent = opts.parent ?? null;
    if (parent && !this.panels.has(parent)) throw new Error(`panel ${id}: unknown parent ${parent}`);
    let hinge = opts.hinge;
    if (parent && !hinge) throw new Error(`panel ${id}: hinge required`);
    if (hinge) {
      // Orient the hinge so a positive rotation lifts the panel toward +Y
      // (the paper's inner side). For rotation about axis d, a point offset w
      // from the hinge moves along d × w; its Y component is -cross2(d, w).
      const d = sub(hinge[1], hinge[0]);
      const w = sub(centroid(poly), hinge[0]);
      if (cross(d, w) > 0) hinge = [hinge[1], hinge[0]];
    }
    this.panels.set(id, { id, poly, parent, hinge, layer: opts.layer ?? 0, group: opts.group, bead: opts.bead });
    this.order.push(id);
    return true;
  }

  step(def: StepDef): number {
    // Drop moves for panels that were clipped away to keep styles simple.
    const moves = def.moves.filter((m) => this.panels.has(m.panel));
    const hide = def.hide?.filter((id) => this.panels.has(id));
    this.steps.push({ ...def, moves, hide });
    return this.steps.length; // 1-based index
  }

  /** Index the next step() call will get. */
  get nextStep() { return this.steps.length + 1; }

  tape(t: Tape) {
    if (this.panels.has(t.panel)) this.tapes.push(t);
  }

  /** Convenience for "these panels all go to these angles" moves. */
  static moves(ids: string[], angle: number, t0?: number, t1?: number): Move[] {
    return ids.map((panel) => ({ panel, angle, t0, t1 }));
  }

  build(): FoldModel {
    return { panels: this.order.map((id) => this.panels.get(id)!), steps: this.steps, tapes: this.tapes };
  }
}
