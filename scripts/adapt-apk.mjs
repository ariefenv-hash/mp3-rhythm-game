/**
 * 第 r55 轮：把 Vite 产物适配为 Capacitor WebView 可加载的相对路径形态。
 * 与 Pages 的「子路径适配」是同一套口径，只是目标为 './' 而非 '/mp3-rhythm-game/'。
 * 用法：VITE_BASE_PATH=./ npm run build && node scripts/adapt-apk.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const read = (f) => fs.readFileSync(path.join(D, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(D, f), s);

// manifest：id / start_url / scope 与图标全部落到相对路径
const m = 'manifest.webmanifest';
const j = JSON.parse(read(m));
for (const k of ['id', 'start_url', 'scope']) j[k] = './';
for (const i of j.icons ?? []) if (i.src.startsWith('/')) i.src = './' + i.src.replace(/^\/+/, '');
write(m, JSON.stringify(j, null, 2));

// index.html：任何残留根绝对路径改相对
let h = read('index.html');
h = h.replace(/(href|src)="\/(?!\/)([^"]*)"/g, '$1="./$2"');
write('index.html', h);

// registerSW.js：Capacitor 的 http://localhost 下注册相对 SW
const rs = 'registerSW.js';
if (fs.existsSync(path.join(D, rs))) {
  write(rs, `if('serviceWorker' in navigator) {window.addEventListener('load', () => {navigator.serviceWorker.register('./sw.js', { scope: './' })})}`);
}

// bundle 内硬编码的背景图根路径
for (const f of fs.readdirSync(path.join(D, 'assets'))) {
  if (!f.endsWith('.js')) continue;
  const p = path.join(D, 'assets', f);
  const t = fs.readFileSync(p, 'utf8');
  // 字符串字面量与模板字符串（coverUrl 用反引号）都要覆盖；
  // (?<!\.) 避免把已适配过的 ./src/... 再次改成 ../src/...
  const next = t.replace(/(?<!\.)\/src\/assets\/images\//g, './src/assets/images/');
  if (next !== t) fs.writeFileSync(p, next);
}
console.log('APK 适配完成：manifest / index.html / registerSW.js / bundle 路径均为相对');
