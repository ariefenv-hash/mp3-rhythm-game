/**
 * 第 r55 轮：统一图标生成（PWA + APK 通用）。
 * 一处定义几何，产出 5 份 SVG 主源与各密度 PNG；纯本机 Chrome 渲染，不引第三方绘图库。
 * 用法：node scripts/gen-icons.mjs
 * CI 侧不跑生成（不需 Playwright），只跑 scripts/verify-icons.mjs --check 核对产物。
 */
import {chromium} from '/opt/yb/runtimes/node/24/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const RES = path.join(ROOT, 'android/app/src/main/res');

const C = {
  stage: '#111317', surface: '#181b22', accent: '#e8a849',
  teal: '#5da9b4', bright: '#f5ce80', ivory: '#f3f0e8', mono: '#ffffff',
};

/** 内容组：四轨 + 判定线 + 四枚错位音符 + 接收点。scale 控制落在安全区内的比例。 */
function content(scale, monochrome = false) {
  const accent = monochrome ? C.mono : C.accent;
  const teal = monochrome ? C.mono : C.teal;
  const bright = monochrome ? C.mono : C.bright;
  const lane = monochrome ? '0.45' : '0.11';
  const receptor = monochrome ? '0.45' : '0.30';
  return `  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <g stroke="#ffffff" stroke-opacity="${lane}" stroke-width="2">
      <line x1="168" y1="92" x2="168" y2="420"/>
      <line x1="256" y1="92" x2="256" y2="420"/>
      <line x1="344" y1="92" x2="344" y2="420"/>
    </g>
    <line x1="92" y1="360" x2="420" y2="360" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>
    <rect x="98" y="262" width="64" height="28" rx="8" fill="${accent}"/>
    <rect x="186" y="132" width="64" height="28" rx="8" fill="${teal}"/>
    <rect x="274" y="196" width="64" height="28" rx="8" fill="${teal}"/>
    <rect x="362" y="292" width="64" height="28" rx="8" fill="${bright}"/>
    <g fill="#ffffff" fill-opacity="${receptor}">
      <rect x="106" y="380" width="48" height="10" rx="5"/>
      <rect x="194" y="380" width="48" height="10" rx="5"/>
      <rect x="282" y="380" width="48" height="10" rx="5"/>
    </g>
    <rect x="370" y="380" width="48" height="10" rx="5" fill="${accent}"/>
  </g>`;
}
const svg = (comment, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n  <!-- ${comment} -->\n${body}\n</svg>\n`;

const SVGS = {
  'icon.svg': svg('统一图标主源 · PWA(any) / Android legacy',
    `  <rect width="512" height="512" rx="112" fill="${C.stage}"/>
  <rect x="28" y="28" width="456" height="456" rx="88" fill="${C.surface}" stroke="${C.ivory}" stroke-opacity="0.08" stroke-width="2"/>
${content(0.82)}`),
  'icon-maskable.svg': svg('PWA maskable：全幅底色 + 中心安全区内容',
    `  <rect width="512" height="512" fill="${C.stage}"/>
  <rect x="28" y="28" width="456" height="456" rx="88" fill="${C.surface}"/>
${content(0.82)}`),
  'icon-round.svg': svg('Android legacy round launcher',
    `  <circle cx="256" cy="256" r="256" fill="${C.stage}"/>
  <circle cx="256" cy="256" r="228" fill="${C.surface}" stroke="${C.ivory}" stroke-opacity="0.08" stroke-width="2"/>
${content(0.82)}`),
  'icon-foreground.svg': svg('Android adaptive foreground（108dp 画布，透明底）', content(0.62)),
  'icon-monochrome.svg': svg('Android 13+ themed icon（monochrome 层，透明底）', content(0.62, true)),
};

for (const [name, text] of Object.entries(SVGS)) fs.writeFileSync(path.join(PUBLIC, name), text);
console.log('SVG 主源 5 份已写入 public/');

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();

async function png(svgName, out, size) {
  const text = fs.readFileSync(path.join(PUBLIC, svgName), 'utf8');
  await page.setViewportSize({width: size, height: size});
  await page.setContent(
    `<style>html,body{margin:0;padding:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${text}`,
    {waitUntil: 'load'}
  );
  fs.mkdirSync(path.dirname(out), {recursive: true});
  await page.screenshot({path: out, omitBackground: true, clip: {x: 0, y: 0, width: size, height: size}});
}

const PWA = [
  ['icon.svg', 'pwa-192x192.png', 192],
  ['icon.svg', 'pwa-512x512.png', 512],
  ['icon-maskable.svg', 'pwa-maskable-512x512.png', 512],
  ['icon.svg', 'apple-touch-icon.png', 180],
];
for (const [s, o, n] of PWA) { await png(s, path.join(PUBLIC, o), n); console.log('PWA', o, n); }

const DENSITIES = [
  ['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432],
];
for (const [d, legacy, fg] of DENSITIES) {
  const dir = path.join(RES, `mipmap-${d}`);
  await png('icon.svg', path.join(dir, 'ic_launcher.png'), legacy);
  await png('icon-round.svg', path.join(dir, 'ic_launcher_round.png'), legacy);
  await png('icon-foreground.svg', path.join(dir, 'ic_launcher_foreground.png'), fg);
  await png('icon-monochrome.svg', path.join(dir, 'ic_launcher_monochrome.png'), fg);
  console.log('APK', d, `legacy ${legacy} / foreground ${fg}`);
}

// adaptive-icon XML（含 Android 13+ monochrome 层）与纯色背景
const anydpi = path.join(RES, 'mipmap-anydpi-v26');
fs.mkdirSync(anydpi, {recursive: true});
const adaptive = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
fs.writeFileSync(path.join(anydpi, 'ic_launcher.xml'), adaptive);
fs.writeFileSync(path.join(anydpi, 'ic_launcher_round.xml'), adaptive);
fs.mkdirSync(path.join(RES, 'values'), {recursive: true});
fs.writeFileSync(path.join(RES, 'values/ic_launcher_background.xml'),
  '<resources>\n    <color name="ic_launcher_background">#111317</color>\n</resources>\n');

await browser.close();
console.log('图标生成完成：5 SVG + 4 PWA PNG + 20 APK PNG + 2 adaptive XML + 背景色');
