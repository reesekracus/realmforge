/**
 * Next month's forecast, worked out off the main thread so the map and the panels stay smooth
 * while the city is reckoned. It receives a copy of the city and steps that copy one month.
 */
import { stepMonth } from './game/sim';
import type { GameState } from './game/state';

self.onmessage = (e: MessageEvent<{ id: number; s: GameState }>) => {
  const { id, s } = e.data;
  try { (self as unknown as Worker).postMessage({ id, r: stepMonth(s) }); }
  catch (err) { (self as unknown as Worker).postMessage({ id, error: String(err) }); }
};
