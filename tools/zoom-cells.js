'use strict'

// 放大查看精灵表里的指定帧（原尺寸排列），用于确认动作。
// 用法: zoom-cells.js <from> <to> [源图] [输出]
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const SRC_DIR = path.join(ROOT, 'assets', 'source')
const TMP_DIR = path.join(os.tmpdir(), 'naiwa-render')
fs.mkdirSync(TMP_DIR, { recursive: true })
const FROM = Number(process.argv[2] || 0)
const TO = Number(process.argv[3] || 7)
const SRC_NAME = process.argv[4] || 'web-spritesheet.png'
const OUT = process.argv[5] || path.join(ROOT, `_zoom-${FROM}-${TO}.png`)

const COLS = 8
const FW = 192
const FH = 208

const page = path.join(TMP_DIR, '_zoom.html')
const srcUrl = pathToFileURL(path.join(SRC_DIR, SRC_NAME)).href
fs.writeFileSync(
  page,
  `<!DOCTYPE html><html><body style="margin:0"><img id="s" src="${srcUrl}"></body></html>`,
  'utf8',
)

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    webPreferences: { contextIsolation: true, offscreen: true },
  })
  await win.loadFile(page)
  await win.webContents.executeJavaScript(
    `new Promise(r => { const i=document.getElementById('s'); i.complete ? r(1) : (i.onload=()=>r(1), i.onerror=()=>r(0)); })`,
  )

  const dataUrl = await win.webContents.executeJavaScript(`(() => {
    const img = document.getElementById('s');
    const from = ${FROM}, to = ${TO};
    const n = to - from + 1;
    const gap = 10, lab = 18;
    const c = document.createElement('canvas');
    c.width = n * (${FW} + gap) + gap;
    c.height = ${FH} + lab + gap * 2;
    const g = c.getContext('2d');
    g.fillStyle = '#F2F3F5';
    g.fillRect(0, 0, c.width, c.height);
    for (let k = 0; k < n; k++) {
      const idx = from + k;
      const col = idx % ${COLS};
      const row = Math.floor(idx / ${COLS});
      const x = gap + k * (${FW} + gap);
      g.fillStyle = '#FFFFFF';
      g.fillRect(x, gap, ${FW}, ${FH});
      g.drawImage(img, col * ${FW}, row * ${FH}, ${FW}, ${FH}, x, gap, ${FW}, ${FH});
      g.fillStyle = '#333';
      g.font = 'bold 13px monospace';
      g.fillText('#' + idx, x + 5, ${FH} + gap + 15);
    }
    return c.toDataURL('image/png');
  })()`)

  fs.writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('saved', OUT)
  app.quit()
})
