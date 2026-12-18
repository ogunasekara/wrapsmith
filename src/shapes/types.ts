/**
 * Gift shapes. A shape only describes its parameters and a 3D mesh; wrapping
 * styles declare which shape ids they support. To add a shape (e.g. a
 * cylinder), register a ShapeDef here and teach one or more styles to plan it.
 */
export interface ShapeParam {
  key: string;
  label: string;
  /** Default in cm. */
  defaultCm: number;
  /** Default when the person works in inches (so they see round numbers). */
  defaultIn?: number;
  minCm: number;
  hint?: string;
}

export interface ShapeDef {
  id: string;
  label: string;
  params: ShapeParam[];
  /** Returns problems with the dimensions (empty when valid). */
  validate(dims: Record<string, number>): string[];
}

export type ShapeDims = Record<string, number>;
