/**
 * 第 r55 轮「图片主题」：上传图片 → 本机 canvas 分析 → AOSP 真源取色 → 整套 M3 色角色。
 *
 * 取色链与实验田/color-notes 同口径，直接消费本仓 drop-in 已移植的：
 *   dynamicColor.ts :: quantizeWsmeans（QuantizerWsmeans.java）
 *                      scoreWallpaperColors（Score.java）
 *                      buildM3Theme（MaterialDynamicColors.java + ColorScheme.java）
 * 变体固定 'fidelity'：让派生色尽量贴近图片原色，不额外做表现力偏移。
 * 图片只在浏览器本机解码，绝不上传；种子与背景存入本机 IndexedDB。
 */
import {
  buildM3Theme,
  extractWallpaperSeeds,
  type M3ThemeTokens,
  type ThemeVariant,
} from '../drop-in/aosp/dynamicColor';
import {type AppPalette, paletteFromTheme} from './palette';

export const IMAGE_THEME_VARIANT: ThemeVariant = 'fidelity';
export const DEFAULT_SEED = '#e8a849';

export interface ImageThemeState {
  seed: string;
  seeds: string[];
  blur: number;
  dim: number;
  /** object URL，仅本次会话有效；背景 Blob 由 IndexedDB 恢复后重建 */
  bgUrl: string | null;
}

export const INITIAL_THEME_STATE: ImageThemeState = {
  seed: '',
  seeds: [],
  blur: 18,
  dim: 0.72,
  bgUrl: null,
};

export interface ThemeAnalysis {
  seeds: string[];
  theme: M3ThemeTokens;
  palette: AppPalette;
}

export function buildThemeFromSeed(seed: string): ThemeAnalysis {
  const theme = buildM3Theme(seed, IMAGE_THEME_VARIANT, true);
  return {seeds: [], theme, palette: paletteFromTheme(theme)};
}

/** 64px 降采样 → RGBA → AOSP 量化 + 打分；返回最多 4 个候选种子（Score #1 为默认）。 */
export async function analyzeImageFile(file: File): Promise<ThemeAnalysis> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = bitmapUrl;
    await img.decode();
    const side = 64;
    const scale = Math.min(side / img.naturalWidth, side / img.naturalHeight, 1);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) throw new Error('无法创建本机画布');
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const seeds = extractWallpaperSeeds(rgba, 4);
    const seed = seeds[0] ?? DEFAULT_SEED;
    const theme = buildM3Theme(seed, IMAGE_THEME_VARIANT, true);
    return {seeds, theme, palette: paletteFromTheme(theme)};
  } finally {
    // 背景展示另存 Blob，不长期持有 object URL
    URL.revokeObjectURL(bitmapUrl);
  }
}

// ===== 本机持久化：IndexedDB `rhythm_theme_v1` =====
const DB_NAME = 'rhythm_theme_v1';
const STORE = 'state';

function openThemeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开主题数据库'));
  });
}

export interface StoredTheme {
  seed: string;
  seeds: string[];
  blur: number;
  dim: number;
  file: Blob | null;
}

export async function loadStoredTheme(): Promise<StoredTheme | null> {
  try {
    const db = await openThemeDb();
    const val = await new Promise<StoredTheme | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get('active');
      req.onsuccess = () => resolve(req.result as StoredTheme | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return val && val.seed ? val : null;
  } catch {
    return null;
  }
}

export async function saveStoredTheme(v: StoredTheme): Promise<boolean> {
  try {
    const db = await openThemeDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v, 'active');
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function clearStoredTheme(): Promise<void> {
  try {
    const db = await openThemeDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete('active');
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  } catch {
    // ignore
  }
}
