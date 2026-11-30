import { describe, expect, it } from 'vitest';
import { TRIES, lockFor, nameKey, validCode, validName } from '../worker/rules';

describe('name and code logins', () => {
  it('names match however they are capitalised or spaced', () => {
    expect(nameKey('  Greg   Baker ')).toBe(nameKey('greg baker'));
    expect(nameKey('ＧＲＥＧ')).toBe('greg');
  });
  it('a name is 2 to 20 letters and a code is exactly 4 digits', () => {
    expect(validName('Al')).toBe(true);
    expect(validName('A')).toBe(false);
    expect(validName('x'.repeat(21))).toBe(false);
    expect(validName('<b>')).toBe(false);
    expect(validCode('0042')).toBe(true);
    expect(['123', '12345', '12a4', 1234].some(validCode)).toBe(false);
  });
  it('five tries, then a lock that grows with each lockout and stops at a day', () => {
    expect(TRIES).toBe(5);
    expect(lockFor(1)).toBe(3 * 60_000);
    expect(lockFor(2)).toBe(6 * 60_000);
    expect(lockFor(3)).toBe(12 * 60_000);
    expect(lockFor(30)).toBe(24 * 3600_000);
  });
});
