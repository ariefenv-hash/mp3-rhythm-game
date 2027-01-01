/**
 * 第 r55 轮：全站唯一调色板口径。
 * 默认值逐字等于原琥珀深色扁平主题；「图片主题」由 AOSP 真源取色
 * （dynamicColor.ts 的 QuantizerWsmeans + Score.java → buildM3Theme）
 * 生成整套 M3 色角色后覆盖。CSS 变量给 DOM，AppPalette 给 Canvas 与实验田组件桥，
 * PWA 与 APK 共用这套注入，不另写一份。
 */
import {type M3ThemeTokens, argbFromHex, hexFromArgb, redFromArgb, greenFromArgb, blueFromArgb} from '../drop-in/aosp/dynamicColor';

export interface LaneColor { main: string; bright: string; rgb: string }

export interface AppPalette {
  stage: string; surface: string; raised: string; selected: string; inset: string;
  preview: string; drawer: string;
  accent: string; onAccent: string; accentBright: string; accentWarm: string;
  teal: string; tealBright: string; tealSoft: string;
  ivory: string; muted: string; ivoryDim: string; ivorySoft: string;
  danger: string; dangerSoft: string; dangerLight: string;
  hairline: string; placeholder: string; handle: string; track: string;
  neutralChip: string; disabled: string;
}

export const DEFAULT_PALETTE: AppPalette = {
  stage: '#111317', surface: '#181b22', raised: '#20242d', selected: '#252a35',
  inset: '#12151a', preview: '#14171c', drawer: '#1c2028',
  accent: '#e8a849', onAccent: '#111317', accentBright: '#f5ce80', accentWarm: '#f2c472',
  teal: '#5da9b4', tealBright: '#91cfd8', tealSoft: '#7fc2cc',
  ivory: '#f3f0e8', muted: '#9e9a90', ivoryDim: '#d6d2c8', ivorySoft: '#c9c4b9',
  danger: '#d96b6b', dangerSoft: '#f0c7c7', dangerLight: '#e58585',
  hairline: '#2b303a', placeholder: '#6f7380', handle: '#3a404b', track: '#2c303a',
  neutralChip: '#7f8794', disabled: '#6e727a',
};

/** CSS 变量名 ↔ palette 字段（index.css :root 的默认值与此表逐项一致）。 */
const CSS_KEYS: (keyof AppPalette)[] = [
  'stage','surface','raised','selected','inset','preview','drawer',
  'accent','onAccent','accentBright','accentWarm','teal','tealBright','tealSoft',
  'ivory','muted','ivoryDim','ivorySoft','danger','dangerSoft','dangerLight',
  'hairline','placeholder','handle','track','neutralChip','disabled',
];

const cssVar = (k: string) => '--c-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

function toneHex(t: M3ThemeTokens, key: 'primary' | 'secondary' | 'tertiary' | 'neutral', tone: number): string {
  const step = t.palettes[key].tones.reduce((best, x) =>
    Math.abs(x.tone - tone) < Math.abs(best.tone - tone) ? x : best
  );
  return step.hex;
}

/** 由 AOSP/MCU 真源主题派生全站调色板；error 色不在 buildM3Theme 返回值里，保留 M3 常量并如实标注。 */
export function paletteFromTheme(t: M3ThemeTokens): AppPalette {
  const neutral80 = toneHex(t, 'neutral', 80);
  const neutral90 = toneHex(t, 'neutral', 90);
  return {
    stage: t.surface,
    surface: t.surfaceContainerLow,
    raised: t.surfaceContainer,
    selected: t.secondaryContainer,
    inset: t.surfaceContainerLowest,
    preview: t.surfaceContainerLowest,
    drawer: t.surfaceContainerLow,
    accent: t.primary,
    onAccent: t.onPrimary,
    accentBright: toneHex(t, 'primary', 90),
    accentWarm: toneHex(t, 'primary', 85),
    teal: t.tertiary,
    tealBright: toneHex(t, 'tertiary', 90),
    tealSoft: toneHex(t, 'tertiary', 80),
    ivory: t.onSurface,
    muted: t.onSurfaceVariant,
    ivoryDim: neutral90,
    ivorySoft: neutral80,
    danger: '#d96b6b',       // M3 error role 未由 buildM3Theme 导出，沿用既有常量
    dangerSoft: '#f0c7c7',
    dangerLight: '#e58585',
    hairline: t.outlineVariant,
    placeholder: t.onSurfaceVariant,
    handle: t.outlineVariant,
    track: t.outlineVariant,
    neutralChip: t.onSurfaceVariant,
    disabled: t.onSurfaceVariant,
  };
}

let CURRENT: AppPalette = DEFAULT_PALETTE;
export const currentPalette = (): AppPalette => CURRENT;

export function applyAppPalette(p: AppPalette): void {
  CURRENT = p;
  const root = document.documentElement;
  for (const k of CSS_KEYS) root.style.setProperty(cssVar(k), p[k]);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', p.stage);
}

export function resetAppPalette(): void {
  CURRENT = DEFAULT_PALETTE;
  const root = document.documentElement;
  for (const k of CSS_KEYS) root.style.removeProperty(cssVar(k));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', DEFAULT_PALETTE.stage);
}

function rgbOf(hex: string): string {
  const a = argbFromHex(hex);
  return `${redFromArgb(a)},${greenFromArgb(a)},${blueFromArgb(a)}`;
}

/** 四轨：外两轨主色、内两轨第三色，与原本的琥珀/青色布局一致。 */
export function getLaneColors(p: AppPalette = CURRENT): LaneColor[] {
  return [
    {main: p.accent, bright: p.accentBright, rgb: rgbOf(p.accent)},
    {main: p.teal, bright: p.tealBright, rgb: rgbOf(p.teal)},
    {main: p.teal, bright: p.tealBright, rgb: rgbOf(p.teal)},
    {main: p.accent, bright: p.accentBright, rgb: rgbOf(p.accent)},
  ];
}

export function getJudgmentColors(p: AppPalette = CURRENT) {
  return {
    perfect: p.accentBright,
    great: p.tealSoft,
    good: p.ivorySoft,
    miss: p.danger,
  };
}

/** 供调试/验证读取当前注入值。 */
export function cssVarsSnapshot(): Record<string, string> {
  const s = getComputedStyle(document.documentElement);
  const out: Record<string, string> = {};
  for (const k of CSS_KEYS) out[cssVar(k)] = s.getPropertyValue(cssVar(k)).trim();
  return out;
}

/** 取色候选的可读色值（与 canvas 无关，导出便于验证）。 */
export const argbHex = hexFromArgb;
