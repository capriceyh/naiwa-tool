'use strict'

// 把 8x9 的精灵表切成缩略图总览，用于肉眼识别每一帧是什么动作。
// 用法: slice-sheet.js [源图] [输出]
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const SRC_DIR = path.join(ROOT, 'assets', 'source')
const TMP_DIR = path.join(os.tmpdir(), 'naiwa-render')
fs.mkdirSync(TMP_DIR, { recursive: true })
const SRC_NAME = process.argv[2] || 'web-spritesheet.png'
const OUT = process.argv[3] || path.join(ROOT, '_grid.png')

const COLS = 8
const ROWS = 9
const FW = 192
const FH = 208

const page = path.join(TMP_DIR, '_slice.html')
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
    const tw = 88, th = 95, gap = 6, lab = 14;
    const c = document.createElement('canvas');
    c.width = ${COLS} * (tw + gap) + gap;
    c.height = ${ROWS} * (th + lab + gap) + gap;
    const g = c.getContext('2d');
    g.fillStyle = '#F2F3F5';
    g.fillRect(0, 0, c.width, c.height);
    for (let r = 0; r < ${ROWS}; r++) {
      for (let col = 0; col < ${COLS}; col++) {
        const x = gap + col * (tw + gap);
        const y = gap + r * (th + lab + gap);
        g.fillStyle = '#FFFFFF';
        g.fillRect(x, y, tw, th);
        g.drawImage(img, col * ${FW}, r * ${FH}, ${FW}, ${FH}, x, y, tw, th);
        g.fillStyle = '#333';
        g.font = '11px monospace';
        const idx = r * ${COLS} + col;
        g.fillText(idx + ' (' + r + ',' + col + ')', x + 3, y + th + 11);
      }
    }
    return c.toDataURL('image/png');
  })()`)

  fs.writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('saved', OUT)
  app.quit()
})
