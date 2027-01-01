/** 实验田 drop-in 组件在本应用的统一参数桥（唯一口径，避免各处自造取值）。 */
import {hexToRgbaWave} from '../drop-in/aosp/dynamicColor';

/** 应用主色：包内 --color-amber-accent #e8a849 */
export const ACCENT_HEX = '#e8a849';
export const STAGE_HEX = '#111317';

/** AospExpressiveSwitch 的必需 AOSP 参数（framework 模式，A17 RippleShader 真移植）。 */
export const switchBridge = {
  mode: 'framework' as const,
  waveColor: hexToRgbaWave(ACCENT_HEX, 0.22),
  sparkleColor: hexToRgbaWave('#ffffff', 0x8d / 255),
  sparkleStrength: 0.3,
  distortionStrength: 1.0,
  systemUiShape: 'circle' as const,
  speedMultiplier: 1.0,
  densityScale: 2.1,
  accentHex: ACCENT_HEX,
  inactiveTrackHex: '#20242d',
  outlineHex: '#9e9a90',
  thumbUncheckedHex: '#9e9a90',
  thumbUncheckedIconHex: '#111317',
};

/** AospExpressiveSlider 的统一参数（XS 轨道 16dp / 手柄 4dp）。 */
export const sliderBridge = {
  size: 'xs' as const,
  compact: true,
  mode: 'framework' as const,
  accentHex: ACCENT_HEX,
  waveColor: hexToRgbaWave(ACCENT_HEX, 0.22),
};

/** 第 r55 轮：图片主题下按当前 accent 重算实验田组件参数（几何与 AOSP 取值不动）。 */
export function sliderBridgeFor(accentHex: string) {
  return {...sliderBridge, accentHex, waveColor: hexToRgbaWave(accentHex, 0.22)};
}
export function switchBridgeFor(accentHex: string) {
  return {...switchBridge, accentHex, waveColor: hexToRgbaWave(accentHex, 0.22)};
}
