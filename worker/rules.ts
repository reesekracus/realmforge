/** Login rules shared by the save service and its tests. */

export const TRIES = 5;
const LOCK_MS = 3 * 60_000;
export const LOCK_MAX = 24 * 3600_000;

/** Names match however they are capitalised or spaced. */
export const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
export const validName = (name: unknown): name is string =>
  typeof name === 'string' && nameKey(name).length >= 2 && nameKey(name).length <= 20 && !/[\u0000-\u001f<>]/.test(name);
export const validCode = (code: unknown): code is string => typeof code === 'string' && /^\d{4}$/.test(code);

/** How long a name stays locked after its n-th lockout. */
export const lockFor = (locks: number) => Math.min(LOCK_MAX, LOCK_MS * 2 ** Math.max(0, locks - 1));

