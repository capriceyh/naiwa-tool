'use strict'

// 生成 README 用的效果图：把五个关键状态并排渲染成一张卡片。
// 全部离屏，不弹窗、不干扰桌面。
// 用法: npx electron tools/preview.js
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const ROOT = path.join(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'docs')
const TMP_HTML = path.join(OUT_DIR, '_preview.html')
const OUT_PNG = path.join(OUT_DIR, 'preview.png')

const CELL_W = 288
const CELL_H = 312
const GAP = 30
const PAD = 42

// 临时 HTML 写在 docs/ 下，所以图片路径要相对它指回条带目录
const IMG_REL = '../src/renderer/img'

// 每个状态取精灵条带里最有代表性的一帧
// zoom < 1 用于蹲下帧：素材里角色本身画得更大，缩一点才能和其它格保持同一视觉高度
const CELLS = [
  { label: '待机', strip: 'strip-idle.png', frame: 2 },
  { label: '跑过来', strip: 'strip-walk-r.png', frame: 3 },
  { label: '指着它', strip: 'strip-wave.png', frame: 1, mirror: true },
  { label: '吞下去', strip: 'strip-squat.png', frame: 4, zoom: 0.86 },
  { label: '捧腹大笑', strip: 'strip-laugh.png', frame: 4 },
]

const W = CELLS.length * CELL_W + (CELLS.length - 1) * GAP + PAD * 2
const H = PAD + 56 + CELL_H + 30 + PAD

// 条带里每帧固定 192x208，读一下 PNG 的 IHDR 就能算出总帧数
function stripWidth(file) {
  const buf = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'img', file))
  return buf.readUInt32BE(16)
}

function html() {
  const cells = CELLS.map((c) => {
    const zoom = c.zoom || 1
    const fw = Math.round(CELL_W * zoom)
    const fh = Math.round(CELL_H * zoom)
    // 整条精灵条带的宽度 = 单帧宽 × 帧数，否则会被压扁成一帧
    const frames = Math.round(stripWidth(c.strip) / 192)
    const x = -fw * c.frame
    // 元素尺寸 = 单帧尺寸，background-size 按「帧数×单帧」设置，这样不会漏出相邻帧
    const box = `width:${fw}px; height:${fh}px; background-size:${fw * frames}px ${fh}px; background-position:${x}px 0;`
    const fx = c.mirror
      ? 'transform: scaleX(-1); filter: drop-shadow(0 10px 16px rgba(0,0,0,.45));'
      : 'filter: drop-shadow(0 10px 16px rgba(0,0,0,.45));'
    return `
      <figure>
        <div class="cell">
          <div class="frame" style="${box} background-image:url('${IMG_REL}/${c.strip}'); ${fx}"></div>
        </div>
        <figcaption>${c.label}</figcaption>
      </figure>`
  }).join('')

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body {
    width:${W}px; height:${H}px; overflow:hidden;
    background:radial-gradient(120% 140% at 50% 0%, #232936 0%, #14161C 65%);
    font-family:'Microsoft YaHei','PingFang SC',system-ui,sans-serif;
    color:#E8EAEF; padding:${PAD}px;
  }
  header { display:flex; align-items:baseline; gap:14px; margin-bottom:22px; }
  h1 { font-size:30px; font-weight:700; letter-spacing:.5px; }
  h1 span { color:#F5D14E; }
  .sub { font-size:15px; color:#8A90A0; }
  .row { display:flex; gap:${GAP}px; }
  figure { width:${CELL_W}px; }
  .cell {
    width:${CELL_W}px; height:${CELL_H}px;
    display:flex; align-items:center; justify-content:center;
  }
  .frame { background-repeat:no-repeat; }
  figcaption {
    margin-top:14px; text-align:center; font-size:17px; color:#C3C8D4; letter-spacing:1px;
  }
</style></head>
<body>
  <header>
    <h1>奶蛙<span>吃文件</span></h1>
    <span class="sub">删文件的时候，让它跑过来一口吞掉</span>
  </header>
  <div class="row">${cells}</div>
</body></html>`
}

app.whenReady().then(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(TMP_HTML, html(), 'utf8')

  const win = new BrowserWindow({
    width: W,
    height: H,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#14161C',
    webPreferences: { offscreen: true, contextIsolation: true },
  })

  await win.loadFile(TMP_HTML)
  await new Promise((r) => setTimeout(r, 1200))

  const img = await win.webContents.capturePage()
  fs.writeFileSync(OUT_PNG, img.toPNG())
  console.log('saved', OUT_PNG, img.getSize())

  try { fs.unlinkSync(TMP_HTML) } catch (_) {}
  app.quit()
})
