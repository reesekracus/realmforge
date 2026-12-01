/**
 * Paints ground chunks off the main thread, so seasons turning and new roads never stall the map.
 * Gets the four ground textures once, then one job per chunk: a compact copy of the map's tiles in,
 * an ImageBitmap out.
 */
import { GroundTextures, paintChunk, unpackTiles, PackedMap, Paint } from './ground';

let tex: GroundTextures | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = (e: MessageEvent<{ tex?: GroundTextures; id?: number; map?: PackedMap; cx?: number; cy?: number; season?: number; paint?: Paint }>) => {
  const d = e.data;
  if (d.tex) { tex = d.tex; return; }
  try {
    const ch = paintChunk(unpackTiles(d.map!), tex!, d.cx!, d.cy!, d.season, d.paint);
    const bmp = (ch.canvas as OffscreenCanvas).transferToImageBitmap();
    post({ id: d.id, bmp, worldX: ch.worldX, worldY: ch.worldY }, [bmp]);
  } catch (err) { post({ id: d.id, error: String(err) }); }
};
