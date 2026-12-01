/**
 * "Riad calm" colour tokens (docs/ui-nuzul.md). Single source: the PrimeNG preset reads them, and they are exposed as
 * CSS variables --p-nuzul-* (bg, surface, text, muted, primary, accent, danger) for our own styles.
 */
export interface ColorTokens {
  readonly bg: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly primary: string;
  readonly accent: string;
  readonly danger: string;
}

export const LIGHT: ColorTokens = {
  bg: '#FBF8F3',
  surface: '#FFFFFF',
  text: '#2A2420',
  muted: '#6E6259',
  primary: '#B5532E',
  accent: '#1F6F5C',
  danger: '#B42318',
};

export const DARK: ColorTokens = {
  bg: '#16130F',
  surface: '#201C17',
  text: '#EDE6DC',
  muted: '#A89C90',
  primary: '#E07A50',
  accent: '#4FB59A',
  danger: '#F97066',
};

/** Terracotta scale around LIGHT.primary (500) for PrimeNG states (hover, active, highlight). */
export const TERRACOTTA = {
  50: '#fbf1ec',
  100: '#f5dccf',
  200: '#ebb9a0',
  300: '#df9270',
  400: '#cf6f48',
  500: '#b5532e',
  600: '#984425',
  700: '#7a361e',
  800: '#5d2917',
  900: '#401c10',
  950: '#2a1209',
} as const;

/** Warm neutral scale from LIGHT.bg (0/50) to DARK.bg (950), used as PrimeNG's surface palette. */
export const SAND = {
  0: '#ffffff',
  50: '#fbf8f3',
  100: '#f3ede4',
  200: '#e6ddd1',
  300: '#d2c6b8',
  400: '#a89c90',
  500: '#8a7e73',
  600: '#6e6259',
  700: '#4a4038',
  800: '#2a2420',
  900: '#201c17',
  950: '#16130f',
} as const;

/** WCAG 2.x relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio between two #RRGGBB colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
