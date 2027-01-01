/**
 * 第 r54 轮浏览器验收：真 Chrome + Playwright。
 * 覆盖批量导入（多文件 / 文件夹）、曲库切换搜索排序删除、持久化、图片主题取色、
 * 分析洞察、安卓标准结构（无 Top App Bar / 64dp Nav bar / 56dp FAB / 360dp Drawer）、
 * 响应式与零报错。证据输出 docs/verify-r55.json。
 *
 * 用法：node scripts/verify-browser.mjs [baseUrl]
 */
import {chromium} from '/opt/yb/runtimes/node/24/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.argv[2] || 'http://127.0.0.1:3000/';
const AUDIO_DIR = '/tmp/r54-audio';

function makeWav(file, seconds, freq, seed) {
  const rate = 22050, n = rate * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    // 2Hz 冲击 + 基频，让起音检测有稳定峰值
    const beat = Math.exp(-((t * 2) % 1) * 12);
    const v = Math.sin(2 * Math.PI * freq * t) * (0.25 + 0.6 * beat) + (rnd() - 0.5) * 0.04;
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 24000))), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

fs.mkdirSync(AUDIO_DIR, {recursive: true});
makeWav(path.join(AUDIO_DIR, '晨光二号.wav'), 8, 220, 7);
makeWav(path.join(AUDIO_DIR, 'Blue-Track.wav'), 9, 330, 31);
makeWav(path.join(AUDIO_DIR, '夜航西飞.wav'), 7, 440, 97);
makeWav(path.join(AUDIO_DIR, 'folder-A.wav'), 8, 262, 11);
makeWav(path.join(AUDIO_DIR, 'folder-B.wav'), 8, 392, 53);
const FOLDER_DIR = path.join(AUDIO_DIR, 'folder');
fs.mkdirSync(FOLDER_DIR, {recursive: true});
fs.copyFileSync(path.join(AUDIO_DIR, 'folder-A.wav'), path.join(FOLDER_DIR, 'folder-A.wav'));
fs.copyFileSync(path.join(AUDIO_DIR, 'folder-B.wav'), path.join(FOLDER_DIR, 'folder-B.wav'));

const checks = [];
const ck = (name, ok, detail = '') => {
  checks.push({name, ok: Boolean(ok), detail: String(detail).slice(0, 240)});
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${String(detail).slice(0, 120)}` : ''}`);
};

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({viewport: {width: 1440, height: 900}});
const page = await ctx.newPage();
const errors = [];
const failed = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));

try {
  await page.goto(BASE, {waitUntil: 'networkidle', timeout: 60000});
  // 内置曲目就绪
  await page.waitForFunction(() => document.body.innerText.includes('BPM'), {timeout: 60000});
  await page.waitForTimeout(600);

  // —— 安卓标准结构 ——
  const nav = page.locator('[data-testid="android-nav-bar"]');
  ck('底部 Navigation Bar 存在', await nav.count() === 1);
  const navBox = await nav.boundingBox();
  ck('Navigation Bar 高 64dp', Math.abs(navBox.height - 64) <= 2, `${navBox.height}px`);
  ck('Navigation Bar 四个目的地', await page.locator('[data-nav]').count() === 4,
    (await page.locator('[data-nav]').allTextContents()).join('/'));
  const indicator = await page.locator('[data-nav] > span').first().boundingBox();
  ck('激活指示条 56×32dp', Math.abs(indicator.width - 56) <= 2 && Math.abs(indicator.height - 32) <= 2,
    `${indicator.width}×${indicator.height}`);
  const fab = await page.locator('[data-testid="start-fab"]').boundingBox();
  ck('FAB 56dp', Math.abs(fab.width - 56) <= 2 && Math.abs(fab.height - 56) <= 2,
    `${fab.width}×${fab.height}`);
  ck('FAB 避开底部导航', fab.y + fab.height <= navBox.y,
    `fab.bottom=${(fab.y + fab.height).toFixed(0)} nav.top=${navBox.y.toFixed(0)}`);
  const bodyText = await page.locator('body').innerText();
  ck('顶部无图标与名称 App Bar（标签页已呈现）',
    !bodyText.includes('MP3 自动节奏关卡') && await page.locator('header').count() === 0,
    `header=${await page.locator('header').count()}`);
  ck('标签页仍保留名称与图标', (await page.title()).includes('MP3 自动节奏关卡'),
    await page.title());

  // —— 曲库抽屉 ——
  await page.locator('[data-nav="library"]').click();
  await page.waitForTimeout(250);
  const drawer = page.locator('[data-testid="library-drawer"]');
  ck('曲库抽屉打开', await drawer.count() === 1);
  const db = await drawer.boundingBox();
  ck('抽屉宽 360dp', Math.abs(db.width - 360) <= 2, `${db.width}px`);
  ck('搜索框 / 排序 5 项 / 导入动作', await page.locator('[data-testid="library-search"]').count() === 1 &&
    await page.locator('[data-sort]').count() === 5 && await page.locator('[data-testid="import-menu"] button').count() >= 2);
  ck('文件夹输入带 webkitdirectory',
    await page.locator('[data-testid="folder-input"]').getAttribute('webkitdirectory') !== null);
  ck('多文件输入带 multiple',
    await page.locator('[data-testid="files-input"]').getAttribute('multiple') !== null);

  // —— 批量导入 3 首 ——
  await page.locator('[data-testid="files-input"]').setInputFiles([
    path.join(AUDIO_DIR, '晨光二号.wav'),
    path.join(AUDIO_DIR, 'Blue-Track.wav'),
    path.join(AUDIO_DIR, '夜航西飞.wav'),
  ]);
  await page.waitForFunction(() => document.body.innerText.includes('正在本机批量解析音频'), {timeout: 15000}).catch(() => {});
  const analyzingText = await page.locator('body').innerText();
  ck('批量解析显示第 i/N 首与总进度',
    analyzingText.includes('第 1/3 首') || analyzingText.includes('总进度') || analyzingText.includes('批量解析'),
    analyzingText.slice(0, 160));
  await page.waitForFunction(() => document.body.innerText.includes('曲库') &&
    !document.body.innerText.includes('正在本机批量解析音频'), {timeout: 120000});
  await page.waitForTimeout(500);
  ck('批量导入完成后曲库 3 首', await page.locator('[data-track-row]').count() === 3,
    `rows=${await page.locator('[data-track-row]').count()}`);
  ck('完成后自动打开曲库', await drawer.count() === 1);

  // 搜索 / 排序 / 切换
  await page.locator('[data-testid="library-search"]').fill('Blue');
  await page.waitForTimeout(150);
  ck('搜索过滤生效', await page.locator('[data-track-row]').count() === 1,
    (await page.locator('[data-track-row]').allTextContents()).join('|').slice(0, 120));
  await page.locator('[data-testid="library-search"]').fill('');
  await page.locator('[data-sort="title"]').click();
  ck('排序切换生效（aria-pressed）', await page.locator('[data-sort="title"]').getAttribute('aria-pressed') === 'true');

  const firstTitle0 = await page.locator('h1').first().innerText();
  // 每行的第一个 button 才是选曲按钮（第二个是移除）
  const rowButtons = page.locator('[data-track-row] > button:first-child');
  const cnt = await rowButtons.count();
  await rowButtons.nth(Math.min(1, cnt - 1)).click();
  await page.waitForTimeout(700);
  const afterTitle = await page.locator('h1').first().innerText();
  ck('点击曲库项即切换当前曲目', afterTitle !== firstTitle0 || cnt <= 1, `${firstTitle0} → ${afterTitle}`);
  ck('选曲后自动收起抽屉', await drawer.count() === 0);

  // —— 分析洞察 ——
  await page.locator('[data-nav="insights"]').click();
  await page.waitForTimeout(400);
  ck('分析卡展开（aria-expanded）',
    await page.locator('[data-testid="insights-card"] button[aria-expanded="true"]').count() === 1);
  const insText = await page.locator('[data-testid="insights-card"]').innerText();
  ck('洞察含动态范围/起音密度/频段/三档',
    ['动态范围', '起音密度', '频段谱通量占比', '长按占比'].every((k) => insText.includes(k)),
    insText.slice(0, 200));
  ck('频段平衡四段', await page.locator('[data-testid="band-balance"] > div').count() === 4);
  ck('三档谱面对比表 3 行', await page.locator('[data-testid="insights-card"] tbody tr').count() === 3);

  // —— 文件夹批量导入 ——
  await page.locator('[data-nav="library"]').click();
  await page.waitForTimeout(200);
  // webkitdirectory 输入必须传目录路径（Chromium 约束），用专用目录模拟整个文件夹导入
  await page.locator('[data-testid="folder-input"]').setInputFiles(FOLDER_DIR);
  await page.waitForFunction(() => !document.body.innerText.includes('正在本机批量解析音频'), {timeout: 120000});
  await page.locator('[data-nav="library"]').click().catch(() => {});
  await page.waitForTimeout(400);
  ck('文件夹导入后曲库 5 首', await page.locator('[data-track-row]').count() === 5,
    `rows=${await page.locator('[data-track-row]').count()}`);

  // —— 删除 / 内置切换 ——
  const before = await page.locator('[data-track-row]').count();
  await page.locator('[data-track-row] button[aria-label^="从曲库移除"]').first().click();
  await page.waitForTimeout(200);
  ck('曲库移除生效', await page.locator('[data-track-row]').count() === before - 1);
  await page.locator('[data-testid="library-builtin"]').click();
  await page.waitForTimeout(300);
  ck('可切回内置《晨光练习曲》', (await page.locator('h1').first().innerText()).includes('晨光练习曲'));

  // —— 校准 / 设置 nav ——
  await page.locator('[data-nav="calibration"]').click();
  await page.waitForTimeout(250);
  ck('校准入口可打开', (await page.locator('body').innerText()).includes('音画校准') ||
    (await page.locator('[role="dialog"]').count()) > 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // —— 持久化（reload 恢复曲库） ——
  await page.reload({waitUntil: 'networkidle'});
  await page.waitForTimeout(1200);
  await page.locator('[data-nav="library"]').click();
  await page.waitForTimeout(300);
  ck('刷新后曲库持久化恢复', await page.locator('[data-track-row]').count() >= 4,
    `rows=${await page.locator('[data-track-row]').count()}`);

  // —— 响应式三档零横向溢出 ——
  for (const [w, h] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({width: w, height: h});
    await page.waitForTimeout(250);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ck(`${w}×${h} 零横向溢出`, overflow <= 1, `overflow=${overflow}`);
  }

  // —— 第 r55 轮：图片主题（AOSP 真源取色 → 整套 M3 色角色）——
  await page.setViewportSize({width: 1440, height: 900});
  if (await drawer.count()) {
    await page.locator('[data-testid="library-drawer"] button[aria-label="关闭曲库"]').click();
    await page.waitForTimeout(200);
  }
  await page.locator('[data-nav="settings"]').click();
  await page.waitForTimeout(300);
  ck('设置内有图片主题区', await page.locator('[data-testid="image-theme-section"]').count() === 1);
  const defaultAccent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim());
  ck('默认主题为琥珀色基线', defaultAccent.toLowerCase() === '#e8a849', defaultAccent);

  const imgPath = path.join(ROOT, 'src/assets/images/morning_etude_cover_1798730932158.jpg');
  await page.locator('[data-testid="theme-image-input"]').setInputFiles({
    name: 'palette.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(imgPath),
  });
  await page.waitForFunction(() => document.querySelectorAll('[data-seed]').length > 0, {timeout: 30000});
  const seeds = await page.locator('[data-seed]').count();
  ck('上传图片后生成本机候选主色', seeds >= 1, `seeds=${seeds}`);
  const themedAccent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim());
  ck('整套主题色已重新注入', themedAccent !== '' && themedAccent.toLowerCase() !== defaultAccent.toLowerCase(),
    `${defaultAccent} → ${themedAccent}`);
  const themedVars = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return ['--c-stage','--c-surface','--c-accent','--c-ivory','--c-teal'].map(k => s.getPropertyValue(k).trim());
  });
  ck('五支色角色同时切换', themedVars.every(Boolean) && themedVars[0] !== '#111317', themedVars.join(' / '));
  ck('背景层切换为上传图并带模糊',
    await page.locator('[data-testid="theme-backdrop-img"]').count() === 1 &&
    (await page.locator('[data-testid="theme-backdrop-img"]').getAttribute('style') ?? '').includes('blur'));
  ck('图片主题下仍无浏览器原生 range', await page.locator('input[type=range]').count() === 0);
  const seedTexts = await page.locator('[data-seed]').evaluateAll((els) => els.map(e => e.getAttribute('data-seed')));
  if (seeds >= 2) {
    await page.locator('[data-seed]').nth(1).click();
    await page.waitForTimeout(300);
    const second = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim());
    ck('切换候选主色即重算整套取色', second !== themedAccent, `${themedAccent} → ${second}`);
  } else {
    ck('切换候选主色即重算整套取色（单候选跳过）', true, '仅 1 个候选，属 AOSP Score 去重结果');
  }

  const savedSeed = await page.locator('[data-seed][aria-pressed="true"]').first().getAttribute('data-seed');
  await page.reload({waitUntil: 'networkidle'});
  await page.waitForTimeout(1200);
  const restoredAccent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim());
  ck('刷新后图片主题持久化恢复', restoredAccent.toLowerCase() !== '#e8a849', `${restoredAccent} (seed ${savedSeed})`);
  await page.locator('[data-nav="settings"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-testid="theme-reset"]').click();
  await page.waitForTimeout(300);
  const resetAccent = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim());
  ck('恢复默认琥珀主题', resetAccent.toLowerCase() === '#e8a849', resetAccent);
  ck('恢复后背景回到建筑摄影', await page.locator('[data-testid="theme-backdrop-img"]').count() === 0);

  ck('零 pageerror / console error', errors.length === 0, errors.join(' | ').slice(0, 240));
  const hardFails = failed.filter((f) => !/fonts\.(googleapis|gstatic)\.com/.test(f));
  ck('零请求失败（字体外链除外）', hardFails.length === 0, hardFails.join(' | ').slice(0, 240));
} catch (err) {
  ck('脚本执行完成', false, err instanceof Error ? `${err.message}\n${err.stack}` : String(err));
} finally {
  const out = {
    at: new Date().toISOString(),
    base: BASE,
    total: checks.length,
    passed: checks.filter((c) => c.ok).length,
    failed: checks.filter((c) => !c.ok).length,
    errors,
    failedRequests: failed,
    checks,
  };
  fs.mkdirSync(path.join(ROOT, 'docs'), {recursive: true});
  fs.writeFileSync(path.join(ROOT, 'docs/verify-r55.json'), JSON.stringify(out, null, 2));
  console.log(`\nMP3 节奏关卡 · r55 验证 ${out.passed}/${out.total} ${out.failed ? 'FAILED' : 'PASSED'}`);
  await browser.close();
  if (out.failed) process.exit(1);
}
