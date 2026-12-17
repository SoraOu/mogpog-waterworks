// Material 3 tonal colors (PLAN-ui-edits-activity-log.md, part A), light and dark.
// Text on its background is 4.5:1 or better; main text and numbers 7:1 or better
// (checked 2026-12-17). Status is always an icon or a word as well as a color.
//
// Screens get the colors for the phone's current mode with `useTheme()` and their
// styles with `makeStyles`, so switching the phone to dark mode changes the app at
// once. The static `M3` / `Colors` exports are the LIGHT colors: only for things
// that must stay light, like the receipt picture that is shared.
import { useMemo, useSyncExternalStore } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

const LIGHT_M3 = {
  primary: '#1B4F72',
  onPrimary: '#FFFFFF',
  primaryContainer: '#CFE5F5',
  onPrimaryContainer: '#0A2E47',
  secondaryContainer: '#D3E9E3',
  onSecondaryContainer: '#0B3B32',

  surface: '#F7F9FC',
  surfaceContainerLow: '#EEF3F8',
  surfaceContainer: '#E6EDF4',
  surfaceContainerHigh: '#DCE6EF',
  onSurface: '#14202B',
  onSurfaceVariant: '#3F4F5C',
  /** text that may be quieter: 5.0:1 on surfaceContainerLow (`outline` is too faint for text) */
  muted: '#5A6A77',
  /** borders and icons only, not text */
  outline: '#6F7F8C',
  outlineVariant: '#C3CFD9',

  success: '#1B6E3A',
  successContainer: '#CDEBD6',
  warning: '#7A4A00',
  warningContainer: '#FFE2B8',
  danger: '#A4262C',
  dangerContainer: '#FADAD8',
};

export type M3Palette = typeof LIGHT_M3;

// Dark: the same hues as tones for a dark background (not the light colors inverted).
// Filled colors are light here, so text on them (onPrimary) is dark.
const DARK_M3: M3Palette = {
  primary: '#9CCBF2',
  onPrimary: '#00314F',
  primaryContainer: '#1E4D6E',
  onPrimaryContainer: '#CFE5F5',
  secondaryContainer: '#2B4A43',
  onSecondaryContainer: '#D3E9E3',

  surface: '#0F1419',
  surfaceContainerLow: '#171D23',
  surfaceContainer: '#1C232A',
  surfaceContainerHigh: '#262E36',
  onSurface: '#E2E8EE',
  onSurfaceVariant: '#C0C8D0',
  muted: '#A0AAB4',
  outline: '#8A949E',
  outlineVariant: '#3F4850',

  success: '#8AD5A0',
  successContainer: '#124D29',
  warning: '#FFBC6B',
  warningContainer: '#5A3A00',
  danger: '#FFB3AE',
  dangerContainer: '#7A1E22',
};

// Sunlight mode: pure black on white, 2 px borders, no tints (for reading meters
// outdoors). Status colors stay dark enough for white, and always come with a word.
const SUN_M3: M3Palette = {
  primary: '#000000',
  onPrimary: '#FFFFFF',
  primaryContainer: '#FFFFFF',
  onPrimaryContainer: '#000000',
  secondaryContainer: '#000000',
  onSecondaryContainer: '#FFFFFF',

  surface: '#FFFFFF',
  surfaceContainerLow: '#FFFFFF',
  surfaceContainer: '#FFFFFF',
  surfaceContainerHigh: '#FFFFFF',
  onSurface: '#000000',
  onSurfaceVariant: '#000000',
  muted: '#000000',
  outline: '#000000',
  outlineVariant: '#000000',

  success: '#00561B',
  successContainer: '#FFFFFF',
  warning: '#663C00',
  warningContainer: '#FFFFFF',
  danger: '#8C0009',
  dangerContainer: '#FFFFFF',
};

/** The old color names, pointing at the M3 colors. Screens move to the M3 names over time. */
function withOldNames(m: M3Palette) {
  const sun = m === SUN_M3;
  return {
    ...m,
    dark: m === DARK_M3,
    sun,
    /** border width on cards, keys and chips: 0 normally, 2 in sunlight mode */
    line: sun ? 2 : 0,
    primaryLight: m === DARK_M3 ? '#BBDCF7' : '#2E6E99',
    primaryDark: m.onPrimaryContainer,
    accent: m.success,
    accentLight: m.successContainer,
    background: m.surface,
    surface: m.surfaceContainerLow,
    surfaceAlt: m.primaryContainer,
    border: m.outlineVariant,
    textPrimary: m.onSurface,
    textSecondary: m.onSurfaceVariant,
    textMuted: m.muted,
    green: m.success,
    greenLight: m.successContainer,
    orange: m.warning,
    orangeLight: m.warningContainer,
    red: m.danger,
    redLight: m.dangerContainer,
    gray: m.muted,
    grayLight: m.surfaceContainer,
  };
}

/**
 * Everything a screen needs, for one mode. NOTE: `surface` is the OLD name (card color,
 * = surfaceContainerLow); the M3 page color is `background`.
 */
export type Theme = ReturnType<typeof withOldNames>;

export const LIGHT: Theme = withOldNames(LIGHT_M3);
export const DARK: Theme = withOldNames(DARK_M3);
export const SUN: Theme = withOldNames(SUN_M3);

// --- sunlight mode (lib/display.ts stores it) ------------------------------------
let sunlight = false;
const listeners = new Set<() => void>();
export function getSunlight(): boolean {
  return sunlight;
}
export function setSunlightState(on: boolean): void {
  if (on === sunlight) return;
  sunlight = on;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useSunlight(): boolean {
  return useSyncExternalStore(subscribe, getSunlight);
}

/** The colors for now: sunlight mode, else the phone's light / dark setting. Updates when either changes. */
export function useTheme(): Theme {
  const scheme = useColorScheme();
  const sun = useSunlight();
  return sun ? SUN : scheme === 'dark' ? DARK : LIGHT;
}

// --- font ---------------------------------------------------------------------------
// Roboto is in the app (assets/fonts, copied into the Android build), one file per
// weight, so the phone's own font setting does not change the app. Android does not
// pick a weight inside a font file, so the weight chooses the file and `fontWeight`
// is removed (keeping it would make Android draw a fake bold on top).
export function fontFor(weight?: string | number): string {
  const w = Number(weight === 'bold' ? 700 : weight === 'normal' || weight == null ? 400 : weight);
  return w >= 700 ? 'AppRoboto-Bold' : w >= 500 ? 'AppRoboto-Medium' : 'AppRoboto-Regular';
}

/** Give every text style the app font (any style with a font size or weight). */
function withFont<T>(styles: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(styles as Record<string, any>)) {
    if (v && typeof v === 'object' && ('fontSize' in v || 'fontWeight' in v) && !('fontFamily' in v)) {
      const { fontWeight, ...rest } = v;
      out[k] = { ...rest, fontFamily: fontFor(fontWeight) };
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

/**
 * Styles that follow the mode:
 *   const useStyles = makeStyles((C) => ({ box: { backgroundColor: C.surface } }));
 *   ... inside the component: const styles = useStyles();
 * Each mode's styles are made once and kept.
 */
export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  build: (C: Theme) => T
): () => T {
  const made = new Map<Theme, T>();
  return function useStyles() {
    const C = useTheme();
    return useMemo(() => {
      let s = made.get(C);
      if (!s) {
        s = StyleSheet.create(withFont(build(C)));
        made.set(C, s);
      }
      return s;
    }, [C]);
  };
}

/** LIGHT colors, M3 names. Only for what must stay light (the shared receipt picture). */
export const M3 = LIGHT_M3;
/** LIGHT colors, old names. Only for what must stay light (the shared receipt picture). */
export const Colors = LIGHT;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const FontSize = {
  xs: 12,
  sm: 13,
  md: 15,
  lg: 18,
  xl: 22,
  xxl: 28,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 999,
} as const;

/** Every touch target is at least this tall and wide. */
export const TOUCH = 48;
