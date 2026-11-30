'use strict'

// 从精灵表裁出一段连续帧，拼成一条横向条带，供 CSS steps 逐帧动画使用。
// 用法: cut-strip.js <from> <to> <out.png> [源图]
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const SRC_DIR = path.join(ROOT, 'assets', 'source')
const TMP_DIR = path.join(os.tmpdir(), 'naiwa-render')
fs.mkdirSync(TMP_DIR, { recursive: true })

const FROM = Number(process.argv[2])
const TO = Number(process.argv[3])
const OUT = process.argv[4]
const SRC_NAME = process.argv[5] || 'web-spritesheet.png'

const COLS = 8
const FW = 192
const FH = 208

if (!OUT || !(TO >= FROM)) {
  console.error('usage: cut-strip.js <from> <to> <out.png> [src.png]')
  process.exit(1)
}

const page = path.join(TMP_DIR, '_cut.html')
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
    const from = ${FROM}, to = ${TO}, n = to - from + 1;
    const c = document.createElement('canvas');
    c.width = n * ${FW};
    c.height = ${FH};
    const g = c.getContext('2d');
    for (let k = 0; k < n; k++) {
      const idx = from + k;
      const col = idx % ${COLS};
      const row = Math.floor(idx / ${COLS});
      g.drawImage(img, col * ${FW}, row * ${FH}, ${FW}, ${FH}, k * ${FW}, 0, ${FW}, ${FH});
    }
    return c.toDataURL('image/png');
  })()`)

  fs.writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log(`saved ${OUT}  ${TO - FROM + 1} frames  ${(TO - FROM + 1) * FW}x${FH}`)
  app.quit()
})
