export interface HSLColor {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export interface EventColorTheme {
  base: string;
  surfaceBg: string;
  surfaceBorder: string;
  surfaceText: string;
  surfaceMutedText: string;
  subEventBg: string;
  lightBg: string;
  lightBorder: string;
  lightText: string;
  tabBg: string;
  tabText: string;
  connectorStroke: string;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return {r: 59, g: 130, b: 246};
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToHsl(hex: string): HSLColor {
  const {r: r255, g: g255, b: b255} = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }

  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const light = clamp(l, 0, 100) / 100;

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function getRelativeLuminance(hex: string): number {
  const {r, g, b} = hexToRgb(hex);
  const linearize = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/**
 * Automatically calculates main event surface + lighter shade for To-Dos & Attachments
 * from a single category or custom color wheel hex.
 */
export function computeEventTheme(
  hex: string,
  overlapLightenSteps = 0,
  darkMode = false
): EventColorTheme {
  const validHex = /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : '#2563EB';
  const hsl = hexToHsl(validHex);

  // Main event block uses a clean, well-balanced mid/rich tint,
  // stepped slightly lighter when overlapping in front of a same-color event
  const baseMainL = clamp(hsl.l, 34, 58);
  const lightenBoost = overlapLightenSteps > 0 ? Math.min(overlapLightenSteps, 3) * 12 : 0;
  const mainL =
    overlapLightenSteps > 0 ? clamp(baseMainL + lightenBoost, 44, 80) : baseMainL;
  const mainS = clamp(hsl.s, 28, 86);
  const base = hslToHex(hsl.h, mainS, mainL);
  const lum = getRelativeLuminance(base);
  const useDarkInkOnMain = lum > 0.36;

  // Lighter version for To-Dos & Attachments (derived from base category saturation)
  const lightBg = hslToHex(hsl.h, clamp(mainS * 0.75, 20, 75), 94);
  const lightBorder = hslToHex(hsl.h, clamp(mainS * 0.75, 22, 72), 81);
  const lightText = hslToHex(hsl.h, clamp(mainS * 0.9, 30, 82), 23);

  const subEventBg = useDarkInkOnMain ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.16)';

  return {
    base,
    surfaceBg: base,
    surfaceBorder: hslToHex(
      hsl.h,
      mainS,
      clamp(mainL - (overlapLightenSteps > 0 ? 14 : 10), 18, 66)
    ),
    surfaceText: useDarkInkOnMain ? '#0F172A' : '#FFFFFF',
    surfaceMutedText: useDarkInkOnMain ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.82)',
    subEventBg,
    lightBg,
    lightBorder,
    lightText,
    tabBg: hslToHex(hsl.h, clamp(mainS * 0.85, 25, 82), 87),
    tabText: hslToHex(hsl.h, clamp(mainS * 0.95, 35, 85), 24),
    connectorStroke: hslToHex(
      hsl.h,
      clamp(mainS * (darkMode ? 0.88 : 0.8), darkMode ? 38 : 30, darkMode ? 88 : 80),
      darkMode ? 72 : 62
    ),
  };
}

/**
 * Accepts any non-empty textual link input without enforcing https:// or www.
 */
export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/**
 * Formats a stored textual link for opening in a new browser tab.
 */
export function toOpenableLinkHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
}

