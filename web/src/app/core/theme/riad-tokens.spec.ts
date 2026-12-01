import { contrast, DARK, LIGHT, luminance } from './riad-tokens';

describe('Riad calm tokens (WCAG 2.2 AA)', () => {
  it('computes known contrast ratios', () => {
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
  });

  describe.each([
    ['light', LIGHT],
    ['dark', DARK],
  ])('%s scheme', (_name, t) => {
    it.each(['text', 'muted', 'primary', 'accent', 'danger'] as const)('%s reaches 4.5:1 on bg and surface', (key) => {
      expect(contrast(t[key], t.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t[key], t.surface)).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('button labels reach 4.5:1 on the primary fill', () => {
    expect(contrast('#FFFFFF', LIGHT.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(DARK.bg, DARK.primary)).toBeGreaterThanOrEqual(4.5);
  });
});
