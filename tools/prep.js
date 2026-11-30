'use strict'

// 处理 ImageGen 产出的图：从边缘泛洪抠掉棋盘格背景（图是 RGB，没有真 alpha），
// 再裁到角色实际范围。牙齿等被角色包围的浅色区域不会被误抠。
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const ROOT = path.join(__dirname, '..')
const SRC = process.argv[2]
// 不传输出路径时，就在源图旁边生成 xxx-cut.png
const OUT =
  process.argv[3] ||
  path.join(
    path.dirname(SRC || '.'),
    `${path.basename(SRC || 'out', path.extname(SRC || ''))}-cut.png`,
  )

if (!SRC) {
  console.error('usage: prep.js <src.png> [out.png]')
  process.exit(1)
}

const fileUrl = 'file:///' + SRC.replace(/\\/g, '/')

const script = `
(async () => {
  const img = new Image();
  img.src = ${JSON.stringify(fileUrl)};
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;

  // 候选背景：低饱和 + 高亮度（棋盘格的白与浅灰都满足，角色奶黄不满足）
  const cand = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    cand[p] = (mx - mn < 26 && mn > 186) ? 1 : 0;
  }

  // 从四边泛洪，只抠与边缘连通的背景
  const bg = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (p) => { if (!bg[p] && cand[p]) { bg[p] = 1; stack[sp++] = p; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp > 0) {
    const p = stack[--sp];
    const x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }

  let removed = 0;
  for (let p = 0; p < w * h; p++) {
    if (bg[p]) { d[p * 4 + 3] = 0; removed++; }
  }

  // 边缘羽化，减少锯齿
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (bg[p]) continue;
      if (bg[p - 1] || bg[p + 1] || bg[p - w] || bg[p + w]) {
        d[p * 4 + 3] = Math.min(d[p * 4 + 3], 140);
      }
    }
  }

  const CLEAN = ${JSON.stringify(process.argv[4] || '')} === 'clean'
  // 左上角有一块与角色无关的橙色杂色（贴边，但角色不在这块区域）
  if (CLEAN) for (let y = 0; y < Math.min(h, 170); y++) {
    for (let x = 0; x < Math.min(w, 120); x++) {
      d[(y * w + x) * 4 + 3] = 0;
    }
  }

  // 右下角的 AI 生成标记：该区域内只保留黄色手臂，其余一律透明
  if (CLEAN) for (let y = Math.max(0, h - 130); y < h; y++) {
    for (let x = Math.max(0, w - 210); x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const isYellow = r > 135 && g > 95 && r - b > 45 && g - b > 18;
      if (!isYellow) d[i + 3] = 0;
    }
  }

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { error: 'empty alpha' };

  ctx.putImageData(id, 0, 0);
  const ow = maxX - minX + 1, oh = maxY - minY + 1;
  const pad = Math.round(Math.max(ow, oh) * 0.055);
  const out = document.createElement('canvas');
  out.width = ow + pad * 2; out.height = oh + pad * 2;
  out.getContext('2d').drawImage(c, minX, minY, ow, oh, pad, pad, ow, oh);

  return { dataUrl: out.toDataURL('image/png'), w: ow, h: oh, removed, box: [minX, minY, maxX, maxY] };
})()
`

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 400,
    height: 400,
    show: false,
    offscreen: true,
    webPreferences: { offscreen: true },
  })
  const tmpHtml = path.join(ROOT, '_prep.html')
  fs.writeFileSync(tmpHtml, '<!DOCTYPE html><html><body></body></html>', 'utf8')
  await win.loadFile(tmpHtml)

  const res = await win.webContents.executeJavaScript(script)
  if (res.error) {
    console.error(res.error)
    app.quit()
    return
  }
  fs.writeFileSync(OUT, Buffer.from(res.dataUrl.split(',')[1], 'base64'))
  console.log('out', OUT, res.w + 'x' + res.h, 'removed', res.removed, 'box', res.box.join(','))
  try { fs.unlinkSync(tmpHtml) } catch (_) {}
  app.quit()
})
