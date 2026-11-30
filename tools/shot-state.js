'use strict'

// 离屏渲染各状态，用于验证动画，不弹窗、不干扰桌面。
const { app, BrowserWindow } = require('electron')
const path = require('path')
const fs = require('fs')

const ROOT = path.join(__dirname, '..')

// out 省略时用 key 命名；point 状态额外注入箭头位置，模拟 aimPointer 的结果
const STATES = [
  { key: 'idle', wait: 700 },
  { key: 'walk', dir: 'right', wait: 400, out: 'walk' },
  { key: 'walk', dir: 'left', wait: 400, out: 'walk-left' },
  { key: 'point', wait: 600, aim: { x: 205, y: 132, deg: 95 }, file: { x: 196, y: 230 } },
  { key: 'gulp', wait: 320 },
  { key: 'laugh', wait: 900 },
  { key: 'deny', wait: 400 },
]

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 240,
    height: 300,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload.js'),
      contextIsolation: true,
      offscreen: true,
    },
  })

  await win.loadFile(path.join(ROOT, 'src', 'renderer', 'pet.html'))
  await new Promise((r) => setTimeout(r, 2200))

  for (const { key, dir, wait, out, aim, file } of STATES) {
    await win.webContents.executeJavaScript(`
      document.body.dataset.state = ${JSON.stringify(key)};
      document.body.dataset.dir = ${JSON.stringify(dir || 'right')};
      ${aim ? `(() => {
        const p = document.getElementById('pointer');
        p.style.left = '${aim.x}px';
        p.style.top = '${aim.y}px';
        p.style.transform = 'translate(-50%, -50%) rotate(${aim.deg}deg)';
      })();` : ''}
      ${file ? `(() => {
        const g = document.getElementById('fileGhost');
        g.style.left = '${file.x}px';
        g.style.top = '${file.y}px';
        g.classList.add('show');
        document.getElementById('fileIcon').src =
          "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 2h9l5 5v15H5z' fill='%234E8BE0'/%3E%3Cpath d='M14 2l5 5h-5z' fill='%23A9C8F0'/%3E%3C/svg%3E";
        document.getElementById('fileName').textContent = '报告.docx';
      })();` : ''}
      ${!file ? `document.getElementById('fileGhost').classList.remove('show');` : ''}
      1
    `)
    await new Promise((r) => setTimeout(r, wait))
    const img = await win.webContents.capturePage()
    fs.writeFileSync(path.join(ROOT, `_state-${out || key}.png`), img.toPNG())
    console.log('saved', out || key, img.getSize())
  }

  // 走路循环逐帧：确认身体颠簸和左右帧切换
  await win.webContents.executeJavaScript(`document.body.dataset.state='walk'; document.body.dataset.dir='right'; 1`)
  await new Promise((r) => setTimeout(r, 60))
  for (let i = 0; i < 6; i++) {
    const img = await win.webContents.capturePage()
    fs.writeFileSync(path.join(ROOT, `_walk-${i}.png`), img.toPNG())
    await new Promise((r) => setTimeout(r, 55))
  }
  console.log('saved walk frames')

  app.quit()
})
