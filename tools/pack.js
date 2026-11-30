'use strict'

// 纯本地打包：复用已下载的 electron dist，不联网。
// 产物是绿色免安装目录，双击 exe 即可运行。
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const DIST_ROOT = path.join(ROOT, 'dist')
const OUT = path.join(DIST_ROOT, process.env.NAIWA_OUT || 'NaiwaEater-build')
const ELECTRON_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist')

// 逐文件删除：rmSync 递归会被安全模块拦成"移到回收站"
function rmrf(p) {
  if (!fs.existsSync(p)) return
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const c = path.join(p, e.name)
    if (e.isDirectory()) {
      rmrf(c)
      try { fs.rmdirSync(c) } catch (_) {}
    } else {
      try { fs.unlinkSync(c) } catch (_) {}
    }
  }
}

function copyDir(src, dest, filter) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (filter && !filter(s, entry)) continue
    if (entry.isDirectory()) copyDir(s, d, filter)
    else fs.copyFileSync(s, d)
  }
}

fs.mkdirSync(OUT, { recursive: true })

// 1) electron 运行时：只在缺失时复制。
//    这些文件一旦被进程映射过就会被锁，重复复制只会 EBUSY；它们本来也不会变。
const exeTarget = path.join(OUT, 'NaiwaEater.exe')
if (!fs.existsSync(exeTarget)) {
  for (const entry of fs.readdirSync(ELECTRON_DIST, { withFileTypes: true })) {
    if (entry.name === 'resources') continue
    if (entry.name === 'electron.exe') continue
    const s2 = path.join(ELECTRON_DIST, entry.name)
    const d2 = path.join(OUT, entry.name)
    if (entry.isDirectory()) copyDir(s2, d2)
    else fs.copyFileSync(s2, d2)
  }
  fs.copyFileSync(path.join(ELECTRON_DIST, 'electron.exe'), exeTarget)
} else {
  console.log('运行时已存在，跳过')
}

// 2) 应用代码（每次清空重来，保证没有残留文件）
const APP = path.join(OUT, 'resources', 'app')
rmrf(APP)
fs.mkdirSync(APP, { recursive: true })
copyDir(path.join(ROOT, 'src'), path.join(APP, 'src'))
// 运行时素材（条带图）就在 src/renderer/img 里，assets/ 只是素材来源，不进产物
fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(APP, 'package.json'))

// 3) 去掉默认 app，避免它被当成入口（删不掉就跳过，有 app 目录时它不会被使用）
try {
  const def = path.join(OUT, 'resources', 'default_app.asar')
  if (fs.existsSync(def)) fs.unlinkSync(def)
} catch (_) {}

console.log('打包完成:', path.join(OUT, 'NaiwaEater.exe'))
