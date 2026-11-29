/** Player colours. Index 0 is always the local player. */
export const PLAYER_COLORS = ['#35E8FF', '#FF4FD8', '#FFB23E', '#8CFF5A', '#A78BFA', '#FF7A45', '#F5F7FF', '#2DD4BF'];

/** Colour-blind friendly set (Okabe–Ito, tuned for a dark background). */
export const PLAYER_COLORS_CB = ['#56B4E9', '#E69F00', '#F0E442', '#CC79A7', '#009E73', '#D55E00', '#FFFFFF', '#0072B2'];

/** Shape glyph per player, drawn on cores in colour-blind mode. */
export const PLAYER_GLYPHS = ['●', '▲', '■', '◆', '★', '✚', '⬟', '✦'];

export const NEUTRAL_BODY = '#B9C6DA';
export const NEUTRAL_EYE = '#7FDBFF';

export const BG = '#070B16';
export const BOARD = '#0B1426';

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function shade(hex: string, amt: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = (c: number): number => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
