'use strict'

// 从条带里取一帧渲染成应用图标（256x256 透明 PNG），给 electron-builder 转 ICO 用。
// 用法: electron tools/make-icon.js [输出路径]
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const OUT = process.argv[2] || path.join(ROOT, 'build', 'icon.png')
const TMP_DIR = path.join(os.tmpdir(), 'naiwa-render')
const TMP_HTML = path.join(TMP_DIR, '_icon.html')

const SIZE = 256
const FRAME = { src: 'strip-idle.png', w: 192, h: 208, index: 2 }

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.mkdirSync(TMP_DIR, { recursive: true })

const imgUrl = pathToFileURL(path.join(ROOT, 'src', 'renderer', 'img', FRAME.src)).href

fs.writeFileSync(
  TMP_HTML,
  `<!DOCTYPE html><html><body style="margin:0;background:transparent">
   <canvas id="c" width="${SIZE}" height="${SIZE}"></canvas></body></html>`,
  'utf8',
)

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, contextIsolation: true },
  })
  await win.loadFile(TMP_HTML)

  const dataUrl = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image()
    img.src = ${JSON.stringify(imgUrl)}
    await img.decode()
    const c = document.getElementById('c')
    const g = c.getContext('2d')
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    // 单帧从条带里按索引取，等比缩进 8% 留白后居中
    const pad = Math.round(${SIZE} * 0.04)
    const box = ${SIZE} - pad * 2
    const k = Math.min(box / ${FRAME.w}, box / ${FRAME.h})
    const w = Math.round(${FRAME.w} * k)
    const h = Math.round(${FRAME.h} * k)
    g.drawImage(
      img,
      ${FRAME.index} * ${FRAME.w}, 0, ${FRAME.w}, ${FRAME.h},
      Math.round((${SIZE} - w) / 2), Math.round((${SIZE} - h) / 2), w, h,
    )
    return c.toDataURL('image/png')
  })()`)

  fs.writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'))
  console.log('saved', OUT)
  try { fs.unlinkSync(TMP_HTML) } catch (_) {}
  app.quit()
})
