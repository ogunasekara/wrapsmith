import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

export type PaperLook = 'stripes' | 'dots' | 'kraft' | 'pines';

export const PAPER_LOOKS: { id: PaperLook; label: string; swatch: string }[] = [
  { id: 'stripes', label: 'Candy stripe', swatch: '#c8323c' },
  { id: 'dots', label: 'Spruce dots', swatch: '#1f5a4a' },
  { id: 'kraft', label: 'Kraft stars', swatch: '#b88a5a' },
  { id: 'pines', label: 'Pine trees (directional)', swatch: '#24324a' },
];

function canvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')!] as const;
}

function finish(c: HTMLCanvasElement): Texture {
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Pattern for the outside of the paper. Canvas "up" (y = 0) is the pattern's
 * up; the renderer maps it so up runs the way the roll says.
 */
export function paperTexture(look: PaperLook): Texture {
  const [c, g] = canvas(256);
  const S = 256;
  if (look === 'stripes') {
    g.fillStyle = '#c8323c'; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#f6efe6'; g.lineWidth = 22;
    for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * S / 2, S); g.lineTo(i * S / 2 + S, 0); g.stroke(); }
    g.strokeStyle = '#e9b949'; g.lineWidth = 4;
    for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * S / 2 + 26, S); g.lineTo(i * S / 2 + S + 26, 0); g.stroke(); }
  } else if (look === 'dots') {
    g.fillStyle = '#1f5a4a'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#e8c35a';
    for (const [x, y, r] of [[40, 40, 12], [168, 104, 12], [104, 200, 12], [232, 232, 6], [232, 8, 6], [8, 232, 6], [8, 8, 6]]) {
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  } else if (look === 'kraft') {
    g.fillStyle = '#b88a5a'; g.fillRect(0, 0, S, S);
    // paper fibre
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,60,30' : '230,200,160'},0.10)`;
      g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 6, 1);
    }
    g.fillStyle = '#f8f4ec';
    for (const [x, y, r] of [[64, 64, 18], [192, 180, 14], [200, 50, 8], [60, 200, 9]]) star(g, x, y, r);
  } else {
    g.fillStyle = '#24324a'; g.fillRect(0, 0, S, S);
    for (const [x, y, s] of [[64, 80, 1], [192, 200, 1], [192, 60, 0.6], [64, 210, 0.6]]) tree(g, x, y, 46 * s);
  }
  return finish(c);
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}

function tree(g: CanvasRenderingContext2D, x: number, y: number, h: number) {
  g.fillStyle = '#7fb069';
  for (let i = 0; i < 3; i++) {
    const w = h * (0.35 + i * 0.18), top = y - h / 2 + i * h * 0.22;
    g.beginPath(); g.moveTo(x, top); g.lineTo(x + w / 2, top + h * 0.42); g.lineTo(x - w / 2, top + h * 0.42); g.closePath(); g.fill();
  }
  g.fillStyle = '#c9a36b'; g.fillRect(x - h * 0.05, y + h * 0.36, h * 0.1, h * 0.16);
  g.fillStyle = '#f2c230'; star(g, x, y - h / 2, h * 0.1);
}

/** Plain inside of the paper with a faint fibre texture. */
export function innerTexture(): Texture {
  const [c, g] = canvas(128);
  g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 400; i++) {
    g.fillStyle = 'rgba(120,120,110,0.05)';
    g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 4, 1);
  }
  return finish(c);
}

/** Cutting mat with a 1 cm / 5 cm grid, in the page's light or dark theme. One tile = 10 cm. */
export function matTexture(dark = true): Texture {
  const [c, g] = canvas(512);
  const ink = dark ? '236,235,230' : '22,22,29';
  g.fillStyle = dark ? '#26262f' : '#cfcec6'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = `rgba(${ink},0.08)`; g.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const p = (i * 512) / 10;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 512); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(512, p); g.stroke();
  }
  g.strokeStyle = `rgba(${ink},${dark ? 0.22 : 0.2})`; g.lineWidth = 2;
  for (const p of [0, 256, 512]) {
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 512); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(512, p); g.stroke();
  }
  return finish(c);
}

/** Corrugated cardboard with "TOP" printed on one face. */
export function boxTextures(): { side: Texture; top: Texture } {
  const make = (label: boolean) => {
    const [c, g] = canvas(256);
    g.fillStyle = '#c49a6c'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(120,80,40,0.10)';
    for (let i = 0; i < 256; i += 6) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); }
    if (label) {
      g.fillStyle = 'rgba(70,40,20,0.75)';
      g.font = '700 54px Archivo, system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TOP', 128, 140);
      g.beginPath(); g.moveTo(128, 60); g.lineTo(150, 95); g.lineTo(106, 95); g.closePath(); g.fill();
    }
    return finish(c);
  };
  return { side: make(false), top: make(true) };
}
