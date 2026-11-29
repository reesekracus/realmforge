import { Texture } from 'pixi.js';

/**
 * Seasonal versions of the painted trees, made once at load time from the summer paintings:
 * fresh green in spring, deeper green in summer, orange and gold in autumn, frosted and
 * snow-dusted in winter. Done per pixel so the brushwork of the original stays intact.
 */
export function seasonTrees(imgs: HTMLImageElement[]): Texture[][] {
  const make = (img: HTMLImageElement, f: (d: Uint8ClampedArray, w: number, h: number) => void) => {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height);
    f(data.data, c.width, c.height);
    g.putImageData(data, 0, 0);
    return Texture.from(c);
  };
  const spring = imgs.map((i) => Texture.from(i));
  const summer = imgs.map((i) => make(i, (d) => each(d, (h, s, l) => [h + 4, s * 1.05, l * 0.94])));
  const turn = (target: number) => (h: number, s: number, l: number): [number, number, number] =>
    h > 50 && h < 180 ? [target + (h - 110) * 0.25, Math.min(1, s * 1.15), l * 1.02] : [h, s, l];
  const autumn = [...imgs.map((i) => make(i, (d) => each(d, turn(24)))), ...imgs.map((i) => make(i, (d) => each(d, turn(42))))];
  const winter = imgs.map((i) => make(i, (d, w, h) => {
    each(d, (hh, s, l) => [hh, s * 0.32, Math.min(1, l * 0.9 + 0.08)]);
    // Snow settles on the lit tops of the crowns.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (d[k + 3] < 40) continue;
      const lum = (0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]) / 255;
      const up = 1 - y / h;
      const snow = Math.max(0, Math.min(0.85, (lum - 0.32) * 2.2 * (0.45 + up)));
      d[k] += (246 - d[k]) * snow; d[k + 1] += (249 - d[k + 1]) * snow; d[k + 2] += (252 - d[k + 2]) * snow;
    }
  }));
  return [spring, summer, autumn, winter];
}

/** Runs a hue (degrees), saturation, lightness change over every visible pixel. */
function each(d: Uint8ClampedArray, f: (h: number, s: number, l: number) => [number, number, number]) {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    const [h2, s2, l2] = f(h, s, l);
    const [r, g, b] = hslToRgb(((h2 % 360) + 360) % 360, Math.max(0, Math.min(1, s2)), Math.max(0, Math.min(1, l2)));
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
