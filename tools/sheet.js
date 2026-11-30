'use strict'

// 把素材目录拼成一张联系表，方便一次性看清所有候选图。
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const ROOT = path.join(__dirname, '..')
const DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'assets', 'source')
const OUT = process.argv[3] ? path.resolve(process.argv[3]) : path.join(ROOT, '_sheet.png')

const files = fs.readdirSync(DIR).filter((f) => /\.(png|jpe?g|gif)$/i.test(f))

const cols = 6
const rows = Math.ceil(files.length / cols)
const cells = files
  .map((f, i) => {
    const src = 'file:///' + path.join(DIR, f).replace(/\\/g, '/')
    return `<div class="cell"><img src="${src}"><span>${i} · ${f}</span></div>`
  })
  .join('')

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#fff;font-family:Consolas,monospace}
.grid{display:grid;grid-template-columns:repeat(6,214px);gap:8px;padding:8px}
/**/.cell{width:214px;height:182px;border:1px solid #ddd;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;background:#fafafa}
.cell img{max-width:206px;max-height:150px;object-fit:contain}
.cell span{font-size:10px;color:#333;margin-top:4px;text-align:center;word-break:break-all}
</style></head><body><div class="grid">${cells}</div></body></html>`

const tmp = path.join(ROOT, '_sheet.html')
fs.writeFileSync(tmp, html, 'utf8')

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1340,
    height: 200 + rows * 190,
    show: false,
    offscreen: true,
    webPreferences: { offscreen: true },
  })
  await win.loadFile(tmp)
  await new Promise((r) => setTimeout(r, 2500))
  const img = await win.webContents.capturePage()
  fs.writeFileSync(OUT, img.toPNG())
  console.log('sheet ->', OUT, img.getSize(), 'count', files.length)
  app.quit()
})
