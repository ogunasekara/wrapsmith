import type { ShapeDef } from './types';

export const box: ShapeDef = {
  id: 'box',
  label: 'Box',
  params: [
    { key: 'length', label: 'Length', defaultCm: 30, defaultIn: 12, minCm: 2, hint: 'Longest side of the top' },
    { key: 'width', label: 'Width', defaultCm: 20, defaultIn: 8, minCm: 2, hint: 'Other side of the top' },
    { key: 'height', label: 'Height', defaultCm: 8, defaultIn: 3, minCm: 1, hint: 'How tall it stands' },
  ],
  validate(d) {
    const errs: string[] = [];
    for (const p of this.params) {
      const v = d[p.key];
      if (!Number.isFinite(v) || v <= 0) errs.push(`Enter a ${p.label.toLowerCase()} greater than zero.`);
    }
    return errs;
  },
};

/** Registry: add new shapes here (cylinder, triangular prism…). */
export const SHAPES: ShapeDef[] = [box];
export const shapeById = (id: string) => SHAPES.find((s) => s.id === id) ?? box;
