import { planEnvelope } from './envelope';
import { planTube } from './tube';
import type { WrapStyle } from './types';

/**
 * Wrapping style registry. Each style declares the shapes it supports and
 * any extra settings; the UI renders those settings automatically.
 * To add a style, write a `plan()` that returns a WrapPlan and add it here.
 */
export const STYLES: WrapStyle[] = [
  {
    id: 'classic',
    label: 'Classic',
    blurb: 'Rolled around the box, ends folded into neat triangles. The one everyone knows.',
    supports: ['box'],
    icon: 'M3 8h18v10H3z M3 8l4-3h10l4 3 M12 8v10',
    plan: (input) => planTube(input, 'folded'),
  },
  {
    id: 'diagonal',
    label: 'Diagonal',
    blurb: 'Box turned 45° on a square sheet; the four corners meet on top. One piece of tape.',
    supports: ['box'],
    icon: 'M12 2l10 10-10 10L2 12z M7 7h10v10H7z',
    plan: (input) =>
      planEnvelope(input, {
        mode: 'flap',
        margin: input.options.overlap,
        label: { place: 'Centre the box, turned 45° so each side faces a corner.', material: 'paper' },
      }),
  },
  {
    id: 'pleated',
    label: 'Pleated',
    blurb: 'The diagonal wrap with crisp accordion pleats across the top flap.',
    supports: ['box'],
    icon: 'M12 2l10 10-10 10L2 12z M7 10h10 M7 13h10 M7 16h10',
    options: [
      { key: 'pleatCount', label: 'Pleats', kind: 'count', default: 4, min: 1, max: 12 },
      { key: 'pleatSpacing', label: 'Pleat spacing', kind: 'length', default: 2.5, min: 0.8, max: 10, hint: 'Gap between ridges on top' },
      { key: 'pleatDepth', label: 'Pleat depth', kind: 'length', default: 1, min: 0.4, max: 4, hint: 'How far each pleat folds back' },
    ],
    plan: (input) => {
      const x = input.options.extra;
      return planEnvelope(input, {
        mode: 'flap',
        margin: input.options.overlap,
        pleats: {
          count: Math.round(x.pleatCount ?? 4),
          spacing: x.pleatSpacing ?? 2.5,
          depth: x.pleatDepth ?? 1,
        },
        label: { place: 'Centre the box, turned 45° so each side faces a corner, with the pleats on the corner nearest you.', material: 'paper' },
      });
    },
  },
  {
    id: 'pillow',
    label: 'Pillow ends',
    blurb: 'Rolled like the classic, but the ends curl softly shut instead of folding flat.',
    supports: ['box'],
    hidden: true, // Parked: see README, "Parked styles".
    icon: 'M5 8h14v8H5z M5 8c-3 1-3 7 0 8 M19 8c3 1 3 7 0 8',
    plan: (input) => planTube(input, 'pillow'),
  },
  {
    id: 'furoshiki',
    label: 'Cloth',
    blurb: 'Japanese cloth wrap: two corners fold over, two tie in a knot on top. No tape.',
    supports: ['box'],
    hidden: true, // Parked: see README, "Parked styles".
    icon: 'M7 10h10v10H7z M10 10c-3-6 1-8 2-4 1-4 5-2 2 4',
    options: [
      { key: 'tieTail', label: 'Knot tails', kind: 'length', default: 20, min: 8, max: 50, hint: 'Extra length on each tying corner' },
    ],
    plan: (input) =>
      planEnvelope(input, {
        mode: 'tie',
        margin: input.options.overlap,
        tieTail: input.options.extra.tieTail ?? 20,
        label: { place: 'Centre the box, turned 45° so each side faces a corner.', material: 'cloth-or-paper' },
      }),
  },
];

export const styleById = (id: string) => STYLES.find((s) => s.id === id) ?? STYLES[0];

/** Styles the UI offers: everything that isn't parked. */
export const OFFERED_STYLES = STYLES.filter((s) => !s.hidden);
