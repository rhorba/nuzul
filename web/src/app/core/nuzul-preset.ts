import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';
import { ColorTokens, DARK, LIGHT, SAND, TERRACOTTA } from './theme/riad-tokens';

function scheme(t: ColorTokens, onPrimary: string, hover: string, active: string) {
  return {
    surface: SAND,
    primary: { color: t.primary, contrastColor: onPrimary, hoverColor: hover, activeColor: active },
    text: { color: t.text, hoverColor: t.text, mutedColor: t.muted, hoverMutedColor: t.text },
    content: { background: t.surface, hoverBackground: t.bg, color: t.text, hoverColor: t.text },
  };
}

function nuzulVars(t: ColorTokens) {
  return { nuzul: { ...t } };
}

/** "Riad calm" (docs/ui-nuzul.md) on Aura. Dark mode is the `.app-dark` class on <html> (ThemeService). */
export const NuzulPreset = definePreset(Aura, {
  semantic: {
    primary: TERRACOTTA,
    colorScheme: {
      light: scheme(LIGHT, '#ffffff', TERRACOTTA[600], TERRACOTTA[700]),
      dark: scheme(DARK, DARK.bg, TERRACOTTA[300], TERRACOTTA[200]),
    },
  },
  extend: {
    colorScheme: {
      light: nuzulVars(LIGHT),
      dark: nuzulVars(DARK),
    },
  },
});
