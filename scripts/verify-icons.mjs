/**
 * 第 r55 轮图标静态自检（纯 Node，无浏览器依赖，CI 可跑）。
 * 核对 PWA / APK 共用图标的文件清单、PNG 尺寸、adaptive XML 与启动主题接线。
 * 用法：node scripts/verify-icons.mjs --check
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = path.join(ROOT, 'public');
const R = path.join(ROOT, 'android/app/src/main/res');
const checks = [];
const ck = (n, ok, d = '') => { checks.push({n, ok: Boolean(ok), d}); if (!ok) console.error('❌ ' + n + (d ? ' — ' + d : '')); };
const exists = (p) => fs.existsSync(p);
const read = (p) => fs.readFileSync(p, 'utf8');

function pngSize(p) {
  const b = fs.readFileSync(p);
  if (b.toString('ascii', 1, 4) !== 'PNG') return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

const SVGS = ['icon.svg', 'icon-maskable.svg', 'icon-round.svg', 'icon-foreground.svg', 'icon-monochrome.svg'];
for (const f of SVGS) {
  const p = path.join(P, f);
  ck('SVG 主源 ' + f, exists(p) && read(p).includes('scale(') && read(p).includes('viewBox="0 0 512 512"'));
}
ck('主源含四轨与判定线', read(path.join(P, 'icon.svg')).includes('x1="168"') && read(path.join(P, 'icon.svg')).includes('y1="360"'));
ck('monochrome 层为纯白图形', /stroke="#ffffff"/.test(read(path.join(P, 'icon-monochrome.svg'))) && !/#e8a849|#5da9b4/.test(read(path.join(P, 'icon-monochrome.svg'))));

const PWA_PNG = [
  ['pwa-192x192.png', 192], ['pwa-512x512.png', 512],
  ['pwa-maskable-512x512.png', 512], ['apple-touch-icon.png', 180],
];
for (const [f, n] of PWA_PNG) {
  const p = path.join(P, f);
  ck(`PWA PNG ${f} ${n}px`, exists(p) && JSON.stringify(pngSize(p)) === JSON.stringify([n, n]),
    exists(p) ? JSON.stringify(pngSize(p)) : 'missing');
}

const DENS = [['mdpi', 48, 108], ['hdpi', 72, 162], ['xhdpi', 96, 216], ['xxhdpi', 144, 324], ['xxxhdpi', 192, 432]];
for (const [d, legacy, fg] of DENS) {
  for (const [name, size] of [['ic_launcher.png', legacy], ['ic_launcher_round.png', legacy],
    ['ic_launcher_foreground.png', fg], ['ic_launcher_monochrome.png', fg]]) {
    const p = path.join(R, `mipmap-${d}`, name);
    ck(`APK ${d} ${name} ${size}px`, exists(p) && JSON.stringify(pngSize(p)) === JSON.stringify([size, size]),
      exists(p) ? JSON.stringify(pngSize(p)) : 'missing');
  }
}

for (const f of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  const p = path.join(R, 'mipmap-anydpi-v26', f);
  const s = exists(p) ? read(p) : '';
  ck(`adaptive ${f} 三层齐备`, s.includes('<background') && s.includes('<foreground') && s.includes('<monochrome'));
}
ck('背景色与主题同值', read(path.join(R, 'values/ic_launcher_background.xml')).includes('#111317'));
ck('colors.xml 与 Web 主色同值',
  read(path.join(R, 'values/colors.xml')).includes('colorAccent">#e8a849'));
const styles = read(path.join(R, 'values/styles.xml'));
ck('启动主题不再引用模板 splash', !styles.includes('@drawable/splash') && styles.includes('@color/ic_launcher_background'));
ck('SplashScreen 图标指向统一前景', styles.includes('windowSplashScreenAnimatedIcon'));
const cap = JSON.parse(read(path.join(ROOT, 'capacitor.config.json')));
ck('Capacitor 配置', cap.webDir === 'dist' && cap.appId === 'com.ariefenv.mp3rhythm');
const resFiles = [];
const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else resFiles.push(p); } };
walk(R);
ck('APK 资源零 splash 残留', !resFiles.some((f) => f.includes('splash')));
ck('APK 资源零模板矢量前景残留', !resFiles.some((f) => f.endsWith('drawable-v24/ic_launcher_foreground.xml')));
// Android XML 注释不允许出现 "--"（AAPT mergeDebugResources 会硬失败），防复发
const xmlComments = [];
for (const f of resFiles.filter((p) => p.endsWith('.xml'))) {
  const s = read(f);
  for (const c of s.matchAll(/<!--([\s\S]*?)-->/g)) if (c[1].includes('--')) xmlComments.push(f);
}
ck('资源 XML 注释无非法 --', xmlComments.length === 0, xmlComments.join(', '));

const failed = checks.filter((c) => !c.ok).length;
console.log(`图标自检 ${checks.length - failed}/${checks.length} ${failed ? 'FAILED' : 'PASSED'}`);
if (process.argv.includes('--json')) {
  fs.mkdirSync(path.join(ROOT, 'docs'), {recursive: true});
  fs.writeFileSync(path.join(ROOT, 'docs/verify-icons.json'), JSON.stringify({
    at: new Date().toISOString(), total: checks.length, failed, checks,
  }, null, 2));
}
if (failed) process.exit(1);
