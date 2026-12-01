import { isSafeReturnPath, safeReturnPath } from './return-path';

describe('return path', () => {
  it.each(['/', '/hotels/1?x=2#top', '/a//b'])('accepts %s', (path) => {
    expect(isSafeReturnPath(path)).toBe(true);
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each([
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    'relative',
    '',
    '/\t/evil.example',
    '/\n/evil.example',
    null,
    42,
  ])('rejects %j', (path) => {
    expect(isSafeReturnPath(path)).toBe(false);
    expect(safeReturnPath(path)).toBe('/');
  });
});
