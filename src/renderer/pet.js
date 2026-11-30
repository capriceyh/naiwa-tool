'use strict'

const api = window.naiwa

const els = {
  body: document.body,
  pointer: document.getElementById('pointer'),
  fileGhost: document.getElementById('fileGhost'),
  fileIcon: document.getElementById('fileIcon'),
  fileName: document.getElementById('fileName'),
}

// 嘴和右手位置（窗口像素坐标，对应 .f-idle 的 249px 高）
const MOUTH = { x: 120, y: 106 }
const HAND = { x: 208, y: 84 }

let seqId = 0
let timers = []
let target = { x: 60, y: 240 }

function wait(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms)
    timers.push(t)
  })
}

function newSeq() {
  timers.forEach(clearTimeout)
  timers = []
  return ++seqId
}

function alive(id) {
  return id === seqId
}

function setState(state) {
  els.body.dataset.state = state
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

function shortName(name, max = 18) {
  if (!name) return ''
  if (name.length <= max) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : ''
  return `${name.slice(0, Math.max(6, max - ext.length - 1))}…${ext}`
}

function aimPointer(t) {
  const dx = t.x - HAND.x
  const dy = t.y - HAND.y
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const rad = (angle * Math.PI) / 180
  // 落在「手 → 文件」连线的中间偏后，太靠文件会挡住图标
  const dist = clamp(Math.hypot(dx, dy) * 0.45, 18, 52)

  els.pointer.style.left = `${clamp(HAND.x + Math.cos(rad) * dist, 18, 226)}px`
  els.pointer.style.top = `${clamp(HAND.y + Math.sin(rad) * dist, 18, 286)}px`
  els.pointer.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`
}

// #fileGhost 的 top 指的是元素顶边，而 ANCHOR 指的是「文件图标中心」，
// 中间差半个图标高。不补这一下，奶蛙跑到位置后图标会比光标低 21px。
const FILE_ICON_H = 42

function ghostPos(t) {
  return {
    // 元素 112 宽、margin-left:-56，left 即中心线；夹在 60~180 保证图标和名字不出窗
    x: clamp(t.x, 60, 180),
    y: clamp(t.y - FILE_ICON_H / 2, 12, 232),
  }
}

function placeFile() {
  const p = ghostPos(target)
  els.fileGhost.style.left = `${p.x}px`
  els.fileGhost.style.top = `${p.y}px`
  els.fileGhost.classList.add('show')
}

// ---------- 流程 ----------

// 主进程已经把窗口挪到起点，这里只负责播走路动作
function onBegin(data) {
  newSeq()
  target = (data && data.target) || { x: 60, y: 240 }
  els.fileName.textContent = shortName(data && data.name)
  if (data && data.icon) els.fileIcon.src = data.icon
  els.fileGhost.classList.remove('show', 'fly')
  els.fileGhost.style.transform = ''
  // 素材有左右两套跑步帧，按主进程算出的行进方向切换
  els.body.dataset.dir = (data && data.dir) === 'left' ? 'left' : 'right'
  setState('walk')
}

function onArrived() {
  newSeq()
  placeFile()
  aimPointer(target)
  setState('point')
}

function onAsk() {
  setState('ask')
}

async function onGulp(data) {
  const id = newSeq()
  setState('ask')

  const gp = ghostPos(target)
  const fx = gp.x
  const fy = gp.y
  const dx = MOUTH.x - fx
  const dy = MOUTH.y - fy

  els.fileGhost.classList.add('fly')
  void els.fileGhost.offsetWidth
  els.fileGhost.style.transform = `translate(${dx}px, ${dy}px) scale(.3)`
  await wait(500)
  if (!alive(id)) return

  els.fileGhost.classList.remove('show')
  setState('gulp')
  await wait(780)
  if (!alive(id)) return

  if (data && data.ok === false) {
    setState('deny')
    await wait(760)
    if (!alive(id)) return
    setState('idle')
    api.send('pet:done')
    return
  }

  // 大笑循环 .55s/圈，1100ms = 正好两圈，收在循环边界上再切回待机，不会跳帧
  setState('laugh')
  await wait(1100)
  if (!alive(id)) return

  setState('idle')
  api.send('pet:done')
}

function onDeny() {
  const id = newSeq()
  els.fileGhost.classList.remove('show', 'fly')
  els.fileGhost.style.transform = ''
  setState('deny')
  wait(780).then(() => {
    if (!alive(id)) return
    setState('idle')
    api.send('pet:done')
  })
}

// ---------- 事件 ----------
api.on('feed:begin', onBegin)
api.on('feed:arrived', onArrived)
api.on('feed:ask', onAsk)
api.on('feed:gulp', onGulp)
api.on('feed:deny', onDeny)

window.addEventListener('dragover', (e) => {
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  els.body.classList.add('drag-over')
})

window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) els.body.classList.remove('drag-over')
})

window.addEventListener('drop', (e) => {
  e.preventDefault()
  els.body.classList.remove('drag-over')
  const file = e.dataTransfer.files && e.dataTransfer.files[0]
  if (!file) return
  const p = api.getPathForFile(file)
  if (p) api.send('pet:drop-file', p)
})

// ---------- 拖动 ----------

let drag = null

function canDrag() {
  const st = els.body.dataset.state
  return st === 'idle' || st === 'deny'
}

window.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !canDrag()) return
  drag = { x: e.screenX, y: e.screenY, moved: false }
  // 指针捕获：这样光标移出窗口范围后仍能收到 move/up，不会拖一半松手
  try { els.body.setPointerCapture(e.pointerId) } catch (_) {}
})

window.addEventListener('pointermove', (e) => {
  if (!drag) return
  if (!drag.moved) {
    if (Math.hypot(e.screenX - drag.x, e.screenY - drag.y) < 4) return
    drag.moved = true
    els.body.classList.add('dragging')
    api.send('pet:drag-begin', { x: drag.x, y: drag.y })
  }
  api.send('pet:drag-move', { x: e.screenX, y: e.screenY })
})

function endDrag(e) {
  if (!drag) return
  const moved = drag.moved
  drag = null
  els.body.classList.remove('dragging')
  try { els.body.releasePointerCapture(e.pointerId) } catch (_) {}

  if (moved) {
    api.send('pet:drag-end')
    return
  }
  // 没拖动 = 点了一下，抖一下回应
  if (els.body.dataset.state !== 'idle') return
  const id = newSeq()
  setState('deny')
  wait(700).then(() => {
    if (alive(id) && els.body.dataset.state === 'deny') setState('idle')
  })
}

window.addEventListener('pointerup', endDrag)
window.addEventListener('pointercancel', endDrag)

// 托盘图标：从待机条带的第一帧里裁出角色本体，缩成 64x64
;(async () => {
  try {
    const img = new Image()
    img.src = 'img/strip-idle.png'
    await img.decode()
    const size = 64
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    const g = c.getContext('2d')
    // 帧尺寸 192x208，角色实际占 (40,5)-(151,202)
    const SW = 112, SH = 198, SX = 40, SY = 5
    const w = Math.round((SW / SH) * size)
    g.drawImage(img, SX, SY, SW, SH, Math.round((size - w) / 2), 0, w, size)
    api.send('pet:cutout', c.toDataURL('image/png'))
  } catch (err) {
    console.error('tray icon failed', err)
  }
})()
