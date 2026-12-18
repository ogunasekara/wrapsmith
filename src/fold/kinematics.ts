import { Matrix4, Vector3 } from 'three';
import type { AssemblyPose, FoldModel } from './types';

export type Angles = Map<string, number>;

export interface StepState {
  angles: Angles;
  assembly: AssemblyPose;
}

/**
 * Cumulative state after each step. states[0] is the flat starting sheet;
 * states[k] is the state once step k (1-based) has finished.
 */
export function stepStates(model: FoldModel): StepState[] {
  const states: StepState[] = [];
  let angles: Angles = new Map(model.panels.map((p) => [p.id, 0]));
  let assembly: AssemblyPose = { rotX: 0, rotY: 0 };
  states.push({ angles, assembly });
  for (const step of model.steps) {
    angles = new Map(angles);
    for (const m of step.moves) angles.set(m.panel, m.angle);
    assembly = { ...assembly, ...step.assembly };
    states.push({ angles, assembly });
  }
  return states;
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Interpolated state while step `step` (1-based) is `t` (0..1) of the way done.
 * Each move eases independently over its own [t0, t1] window.
 */
export function stateAt(model: FoldModel, states: StepState[], step: number, t: number): StepState {
  if (step <= 0) return states[0];
  const prev = states[step - 1];
  const next = states[step];
  if (t >= 1) return next;
  const def = model.steps[step - 1];
  const angles = new Map(prev.angles);
  for (const m of def.moves) {
    const t0 = m.t0 ?? 0, t1 = m.t1 ?? 1;
    const local = Math.min(1, Math.max(0, (t - t0) / Math.max(1e-6, t1 - t0)));
    const a0 = prev.angles.get(m.panel) ?? 0;
    angles.set(m.panel, a0 + (m.angle - a0) * easeInOut(local));
  }
  const e = easeInOut(t);
  const assembly: AssemblyPose = {
    rotX: prev.assembly.rotX + (next.assembly.rotX - prev.assembly.rotX) * e,
    rotY: prev.assembly.rotY + (next.assembly.rotY - prev.assembly.rotY) * e,
  };
  return { angles, assembly };
}

const DEG = Math.PI / 180;

/**
 * Local→assembly matrix for each panel: maps flat sheet points (x, 0, z)
 * to their folded positions (before the whole-assembly rotation).
 */
export function panelMatrices(model: FoldModel, angles: Angles): Map<string, Matrix4> {
  const out = new Map<string, Matrix4>();
  const axis = new Vector3();
  const tmp = new Matrix4();
  for (const p of model.panels) {
    // Panels are stored parent-before-child by the builder.
    const m = p.parent ? out.get(p.parent)!.clone() : new Matrix4();
    if (p.hinge) {
      const [a, b] = p.hinge;
      const theta = (angles.get(p.id) ?? 0) * DEG;
      if (theta !== 0) {
        axis.set(b[0] - a[0], 0, b[1] - a[1]).normalize();
        m.multiply(tmp.makeTranslation(a[0], 0, a[1]));
        m.multiply(tmp.makeRotationAxis(axis, theta));
        m.multiply(tmp.makeTranslation(-a[0], 0, -a[1]));
      }
    }
    out.set(p.id, m);
  }
  return out;
}

/** Rotation applied to the whole assembly, pivoting about the gift's centre. */
export function assemblyMatrix(pose: AssemblyPose, pivotY: number): Matrix4 {
  const m = new Matrix4().makeTranslation(0, pivotY, 0);
  m.multiply(new Matrix4().makeRotationY(pose.rotY * DEG));
  m.multiply(new Matrix4().makeRotationX(pose.rotX * DEG));
  m.multiply(new Matrix4().makeTranslation(0, -pivotY, 0));
  return m;
}
