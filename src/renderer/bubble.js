'use strict'

const api = window.naiwa

const fname = document.getElementById('fname')
const sub = document.getElementById('sub')
const bar = document.getElementById('bar')
const confirmBtn = document.getElementById('confirm')
const cancelBtn = document.getElementById('cancel')

// 自动吞掉的倒计时（毫秒）
const AUTO_MS = 3200

let started = false
let done = false
let raf = null
let startAt = 0
// 副标题右侧那段固定信息（大小 / 文件夹），倒计时每帧只换秒数，别把它冲掉
let meta = ''

function fmtSize(bytes) {
  if (!bytes || bytes < 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`
}

function shortName(name, max = 24) {
  if (!name) return '这个文件'
  if (name.length <= max) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot) : ''
  const keep = Math.max(6, max - ext.length - 3)
  return `${name.slice(0, keep)}...${ext}`
}

function tick(now) {
  if (done) return
  const elapsed = now - startAt
  const left = Math.max(0, AUTO_MS - elapsed)
  const ratio = left / AUTO_MS

  bar.style.transform = `scaleX(${ratio})`

  const sec = (left / 1000).toFixed(1)
  sub.textContent = meta
    ? `${sec} 秒后自动吞掉 · ${meta}`
    : `${sec} 秒后自动吞掉 · 后悔就点「算了」`

  if (left <= 0) {
    finish()
    return
  }
  raf = requestAnimationFrame(tick)
}

function finish() {
  if (done) return
  done = true
  if (raf) cancelAnimationFrame(raf)
  api.send('bubble:confirm')
}

function abort() {
  if (done) return
  done = true
  if (raf) cancelAnimationFrame(raf)
  api.send('bubble:cancel')
}

api.on('bubble:data', (data) => {
  if (!data) return
  fname.textContent = shortName(data.name)
  fname.title = data.name || ''

  if (data.isDir) {
    meta = '整个文件夹进回收站'
  } else {
    meta = fmtSize(data.size)
  }
  sub.textContent = meta ? meta : ''

  if (started) return
  started = true
  startAt = performance.now()
  raf = requestAnimationFrame(tick)
})

confirmBtn.addEventListener('click', finish)
cancelBtn.addEventListener('click', abort)

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') abort()
  if (e.key === 'Enter') finish()
})

window.addEventListener('load', () => {
  confirmBtn.focus()
})
