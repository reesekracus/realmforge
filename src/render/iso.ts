/** Isometric tile size in world pixels at zoom 1. */
export const TW = 64;
export const TH = 32;

/** World position of a tile's centre. */
export const isoX = (x: number, y: number) => ((x - y) * TW) / 2;
export const isoY = (x: number, y: number) => ((x + y) * TH) / 2;

/** The tile under a world position. */
export function tileFromWorld(wx: number, wy: number) {
  const a = wx / (TW / 2), b = wy / (TH / 2);
  return { x: Math.floor((a + b) / 2 + 0.5), y: Math.floor((b - a) / 2 + 0.5) };
}
