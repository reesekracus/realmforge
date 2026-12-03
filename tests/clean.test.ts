import { describe, expect, it } from 'vitest';
import { cleanMeta, cleanName, safeThumb } from '../src/cloud';

describe('what a save may show on the page', () => {
  it('names lose markup characters and are kept short', () => {
    expect(cleanName('<svg onload=alert(1)>')).toBe('svg onload=alert(1)');
    expect(cleanName('Bree "the" `Brave`')).toBe('Bree the Brave');
    expect(cleanName(42)).toBe('');
    expect(cleanName('x'.repeat(99), 24)).toHaveLength(24);
  });
  it('a thumbnail is only ever a picture the game painted', () => {
    expect(safeThumb('data:image/webp;base64,AAAA+/==')).toBe('data:image/webp;base64,AAAA+/==');
    expect(safeThumb('x) ; background:url(https://evil.example/')).toBeUndefined();
    expect(safeThumb('data:image/svg+xml;base64,AAAA')).toBeUndefined();
    expect(safeThumb('javascript:alert(1)')).toBeUndefined();
  });
  it('save details from the cloud are cleaned field by field', () => {
    const m = cleanMeta({ city: '<b>X</b>', label: 'a"b', race: 'trolls', people: '<i>', year: 3, device: '<img>', thumb: 'nope', gold: 12 });
    expect(m).toMatchObject({ city: 'bX/b', label: 'ab', race: 'humans', people: 0, year: 3, device: 'img', gold: 12 });
    expect(m.thumb).toBeUndefined();
    expect(cleanMeta(null).race).toBe('humans');
  });
});
