/** All geometry is computed in centimetres; these helpers format for display. */
export type Unit = 'in' | 'cm';
export const CM_PER_IN = 2.54;

const FRACTIONS: Record<number, string> = { 0: '', 1: '⅛', 2: '¼', 3: '⅜', 4: '½', 5: '⅝', 6: '¾', 7: '⅞' };

export function toUnit(cm: number, unit: Unit) {
  return unit === 'in' ? cm / CM_PER_IN : cm;
}
export function fromUnit(v: number, unit: Unit) {
  return unit === 'in' ? v * CM_PER_IN : v;
}

export type Rounding = 'nearest' | 'up';

/**
 * Format a length for people holding a ruler: inches to the nearest ⅛
 * (or ¼ for cut sizes), centimetres to the nearest 0.5.
 */
export function fmt(cm: number, unit: Unit, rounding: Rounding = 'nearest', withUnit = true): string {
  const r = rounding === 'up' ? Math.ceil : Math.round;
  if (unit === 'in') {
    const eighths = r((cm / CM_PER_IN) * 8 - 1e-6 * (rounding === 'up' ? 1 : 0));
    const whole = Math.floor(eighths / 8);
    const frac = FRACTIONS[eighths % 8];
    const body = whole === 0 && frac ? frac : `${whole}${frac}`;
    return withUnit ? `${body}″` : body;
  }
  const half = r(cm * 2 - 1e-6 * (rounding === 'up' ? 1 : 0)) / 2;
  const body = Number.isInteger(half) ? `${half}` : half.toFixed(1);
  return withUnit ? `${body} cm` : body;
}

/** Cut sizes are always rounded up so the paper is never too short. */
export const fmtCut = (cm: number, unit: Unit) => {
  if (unit === 'in') {
    const quarters = Math.ceil((cm / CM_PER_IN) * 4 - 1e-6);
    return fmt((quarters / 4) * CM_PER_IN, unit);
  }
  return fmt(cm, unit, 'up');
};

/** Rounded cut value in cm (what the person will actually cut). */
export function roundCut(cm: number, unit: Unit): number {
  if (unit === 'in') return (Math.ceil((cm / CM_PER_IN) * 4 - 1e-6) / 4) * CM_PER_IN;
  return Math.ceil(cm * 2 - 1e-6) / 2;
}

export function fmtNumber(cm: number, unit: Unit, digits = 2): string {
  const v = toUnit(cm, unit);
  return (Math.round(v * 10 ** digits) / 10 ** digits).toString();
}

/** Long lengths (ribbon) read better as m / yd + remainder. */
export function fmtLong(cm: number, unit: Unit): string {
  if (unit === 'in') {
    const inches = Math.ceil(cm / CM_PER_IN);
    if (inches < 36) return `${inches}″`;
    const yd = Math.floor(inches / 36);
    const rest = inches - yd * 36;
    return rest ? `${yd} yd ${rest}″` : `${yd} yd`;
  }
  const c = Math.ceil(cm);
  if (c < 100) return `${c} cm`;
  return `${(c / 100).toFixed(2).replace(/0$/, '')} m`;
}
