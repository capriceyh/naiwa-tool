'use strict'

const { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const shellMenu = require('./shell-menu')

// 打包后 app 目录被塞进只读的 asar，日志只能写到 userData；开发时留在项目根方便看
const LOG_FILE = (() => {
  try {
    return app.isPackaged
      ? path.join(app.getPath('userData'), 'naiwa.log')
      : path.join(__dirname, '..', 'naiwa.log')
  } catch (_) {
    return path.join(__dirname, '..', 'naiwa.log')
  }
})()
let logStarted = false

function log(...args) {
  const line = `${new Date().toISOString()} ${args.join(' ')}`
  console.log(line)
  try {
    if (!logStarted) {
      logStarted = true
      fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true })
      fs.writeFileSync(LOG_FILE, `${line}\n`)
    } else {
      fs.appendFileSync(LOG_FILE, line + '\n')
    }
  } catch (_) {}
}

log('--- boot ---', JSON.stringify(process.argv))

const PET_W = 240
const PET_H = 300
const BUBBLE_W = 380
const BUBBLE_H = 152

let petWin = null
let bubbleWin = null
let tray = null
let trayImage = null
let petReady = false
let current = null
const feedQueue = []

// ---------- 单实例：右键菜单第二次唤起时，把文件交给已运行的实例 ----------
if (!app.requestSingleInstanceLock()) {
  // 第二个实例只负责把文件转交给主实例，然后立刻退出。
  // 必须 return，否则会继续往下建窗口、抢日志、重复触发删除流程。
  log('another instance is running, quit')
  app.quit()
  return
}

app.on('second-instance', (_e, argv) => {
  log('second-instance', JSON.stringify(argv))
  const file = parseFeedArgv(argv)
  log('parsed feed =', String(file))
  if (file) enqueueFeed(file)
})

function parseFeedArgv(argv) {
  const eqArg = argv.find((a) => typeof a === 'string' && a.startsWith('--feed='))
  if (eqArg) return eqArg.slice(7).replace(/^"|"$/g, '')

  const i = argv.indexOf('--feed')
  if (i > -1) {
    // Electron 会把自己的开关（如 --allow-file-access-from-files）插进来，
    // 也可能把 "." 排到后面，所以跳过所有 flag 和 .
    for (let j = i + 1; j < argv.length; j++) {
      const a = argv[j]
      if (typeof a !== 'string' || !a) continue
      if (a.startsWith('-') || a === '.') continue
      return a.replace(/^"|"$/g, '')
    }
  }

  // 「发送到」菜单和"把文件拖到 exe 上"都只传一个裸路径，没有 --feed
  for (let j = 1; j < argv.length; j++) {
    const a = argv[j]
    if (typeof a !== 'string' || !a) continue
    if (a.startsWith('-') || a === '.') continue
    try {
      if (fs.existsSync(a)) return a
    } catch (_) {}
  }
  return null
}

// ---------- 窗口 ----------
function createPetWindow() {
  const wa = screen.getPrimaryDisplay().workArea
  petWin = new BrowserWindow({
    width: PET_W,
    height: PET_H,
    x: wa.x + wa.width - PET_W - 48,
    y: wa.y + wa.height - PET_H - 48,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })

  petWin.setAlwaysOnTop(true, 'screen-saver')
  petWin.setVisibleOnAllWorkspaces(true)
  petWin.loadFile(path.join(__dirname, 'renderer', 'pet.html'))

  petWin.webContents.on('did-finish-load', () => {
    petReady = true
    petWin.showInactive()
    drainQueue()
  })

  petWin.on('closed', () => {
    log('pet window closed')
    petWin = null
    petReady = false
  })

  petWin.webContents.on('render-process-gone', (_e, details) => {
    log('renderer gone', JSON.stringify(details))
  })
}

function positionBubble() {
  const b = petWin.getBounds()
  const wa = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y }).workArea

  // 气泡尾巴在水平 66% 处，让它对准窗口里的文件锚点
  let x = Math.round(b.x + ANCHOR.x - BUBBLE_W * 0.66)
  let y = Math.round(b.y - BUBBLE_H + 26)

  x = Math.min(Math.max(wa.x + 8, x), wa.x + wa.width - BUBBLE_W - 8)
  if (y < wa.y + 8) y = b.y + b.height - 26
  y = Math.min(Math.max(wa.y + 8, y), wa.y + wa.height - BUBBLE_H - 8)
  return { x, y }
}

function showBubble() {
  if (!current) return
  if (bubbleWin) return

  const { x, y } = positionBubble()
  bubbleWin = new BrowserWindow({
    width: BUBBLE_W,
    height: BUBBLE_H,
    x,
    y,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  bubbleWin.setAlwaysOnTop(true, 'screen-saver')
  bubbleWin.loadFile(path.join(__dirname, 'renderer', 'bubble.html'))

  bubbleWin.webContents.on('did-finish-load', () => {
    bubbleWin.webContents.send('bubble:data', {
      name: current.name,
      isDir: current.isDir,
      size: current.size,
      icon: current.icon,
    })
    bubbleWin.showInactive()
    bubbleWin.focus()
  })

  bubbleWin.on('closed', () => {
    bubbleWin = null
  })
}

function closeBubble() {
  if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.close()
  bubbleWin = null
}

// ---------- 喂食流程 ----------
function enqueueFeed(filePath) {
  feedQueue.push(filePath)
  drainQueue()
}

function drainQueue() {
  log('drainQueue ready=', petReady, 'current=', !!current, 'queue=', feedQueue.length)
  if (!petReady || current) return
  const next = feedQueue.shift()
  if (!next) return
  startFeed(next)
}

// 文件在窗口内的锚点（右下），奶蛙站在左上方指着它
const ANCHOR = { x: 196, y: 230 }
const WALK_DIST = 360
const WALK_MS = 1150
const ASK_DELAY = 850

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

function walkTo(tx, ty, duration) {
  return new Promise((resolve) => {
    const [sx, sy] = petWin.getPosition()
    const steps = Math.max(1, Math.round(duration / 16))
    let i = 0
    const timer = setInterval(() => {
      if (!petWin || petWin.isDestroyed() || !current) {
        clearInterval(timer)
        resolve()
        return
      }
      i++
      const t = Math.min(1, i / steps)
      const e = 1 - Math.pow(1 - t, 3)
      petWin.setPosition(Math.round(sx + (tx - sx) * e), Math.round(sy + (ty - sy) * e))
      if (i >= steps) {
        clearInterval(timer)
        resolve()
      }
    }, 16)
  })
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function startFeed(filePath) {
  log('startFeed', filePath)
  let stat
  try {
    stat = fs.statSync(filePath)
  } catch (_) {
    return
  }

  const name = path.basename(filePath) || filePath
  let icon = null
  try {
    const ni = await app.getFileIcon(filePath, { size: 'large' })
    icon = ni.toDataURL()
  } catch (_) {}

  const cursor = screen.getCursorScreenPoint()
  const wa = screen.getDisplayNearestPoint(cursor).workArea

  // 让"文件"落在这个位置：窗口锚点对准光标
  const goalX = clamp(cursor.x - ANCHOR.x, wa.x + 8, wa.x + wa.width - PET_W - 8)
  const goalY = clamp(cursor.y - ANCHOR.y, wa.y + 8, wa.y + wa.height - PET_H - 8)

  // 起点：目标左侧一段距离，左边放不下就换右边
  let startX = goalX - WALK_DIST
  if (startX < wa.x + 8) startX = goalX + WALK_DIST
  startX = clamp(startX, wa.x + 8, wa.x + wa.width - PET_W - 8)

  current = {
    path: filePath,
    name,
    isDir: stat.isDirectory(),
    size: stat.size,
    icon,
    goalX,
    goalY,
  }

  petWin.setPosition(Math.round(startX), Math.round(goalY))
  petWin.webContents.send('feed:begin', {
    name,
    icon,
    isDir: current.isDir,
    dir: goalX >= startX ? 'right' : 'left',
  })

  await walkTo(goalX, goalY, WALK_MS)
  if (!current) return

  // 窗口被屏幕边缘夹住时，ANCHOR 不一定还压在光标上。
  // 用「实际落位后的窗口坐标」反推光标在窗口内的位置，幽灵才会精准盖住文件。
  // 再夹到窗口内，避免幽灵跑到窗外看不见。
  const [fx, fy] = petWin.getPosition()
  const target = {
    x: clamp(cursor.x - fx, 60, 180),
    y: clamp(cursor.y - fy, 34, PET_H - 76),
  }
  petWin.webContents.send('feed:arrived', { target })
  await sleep(ASK_DELAY)
  if (!current) return

  petWin.webContents.send('feed:ask')
  showBubble()
}

// 把奶蛙挪到光标旁边，返回光标在窗口内的相对坐标（用来画"指着"的方向）
function movePetNearCursor() {
  const pt = screen.getCursorScreenPoint()
  const disp = screen.getDisplayNearestPoint(pt)
  const wa = disp.workArea
  log('cursor', JSON.stringify(pt), 'wa', JSON.stringify(wa), 'scale', disp.scaleFactor, 'allDisplays', screen.getAllDisplays().length)

  let x = pt.x + 26
  if (x + PET_W > wa.x + wa.width - 8) x = pt.x - PET_W - 26
  let y = pt.y - PET_H + 72

  x = Math.min(Math.max(wa.x + 8, x), wa.x + wa.width - PET_W - 8)
  y = Math.min(Math.max(wa.y + 8, y), wa.y + wa.height - PET_H - 8)

  petWin.setPosition(Math.round(x), Math.round(y))
  log('setPosition', Math.round(x), Math.round(y), '-> bounds', JSON.stringify(petWin.getBounds()))
  return { x: pt.x - Math.round(x), y: pt.y - Math.round(y) }
}

async function doTrash() {
  if (!current) return
  const target = current
  closeBubble()
  try {
    // 移到回收站，用户可以随时还原。绝不永久删除。
    // trashItem 在 Windows 上只认反斜杠绝对路径
    await shell.trashItem(path.resolve(target.path))
    petWin.webContents.send('feed:gulp', { ok: true, name: target.name })
  } catch (err) {
    log('trash failed', String(err))
    petWin.webContents.send('feed:gulp', {
      ok: false,
      name: target.name,
      error: String((err && err.message) || err),
    })
  }
}

function cancelFeed() {
  closeBubble()
  if (petWin) petWin.webContents.send('feed:deny')
}

function resetFeed() {
  current = null
  drainQueue()
}

// ---------- 托盘 ----------
function buildTrayMenu() {
  const st = trayMenuState
  const items = [
    { label: '把文件交给奶蛙的方式', enabled: false },
    {
      label: '　右键菜单（Win11 在「显示更多选项」里）',
      type: 'checkbox',
      checked: Boolean(st.reg),
      click: async (item) => {
        if (item.checked) await shellMenu.register()
        else await shellMenu.unregister()
        saveSettings({ integration: item.checked })
        await refreshTray()
      },
    },
    {
      label: '　发送到（右键 → 发送到 → 喂给奶蛙）',
      type: 'checkbox',
      checked: Boolean(st.send),
      click: async (item) => {
        if (item.checked) await shellMenu.register()
        else await shellMenu.unregister()
        saveSettings({ integration: item.checked })
        await refreshTray()
      },
    },
    { type: 'separator' },
    { label: '让我看看奶蛙', click: () => {
      // 窗口要是意外死掉了，这里顺手把它救回来，不然托盘就成了摆设
      if (!petWin || petWin.isDestroyed()) { createPetWindow(); return }
      petWin.showInactive()
    } },
    { label: '把奶蛙叫到鼠标这里', click: () => petWin && movePetNearCursor() },
    { type: 'separator' },
    { label: '退出', click: () => { log('tray quit'); app.quit() } },
  ]
  return Menu.buildFromTemplate(items)
}

const trayMenuState = { reg: false, send: false }

async function refreshTray() {
  trayMenuState.reg = await shellMenu.isRegistered()
  trayMenuState.send = shellMenu.isSendToRegistered()
  log('tray state', JSON.stringify(trayMenuState))
  if (tray) {
    tray.setContextMenu(buildTrayMenu())
    tray.setToolTip(
      trayMenuState.reg || trayMenuState.send
        ? '奶蛙 · 选中文件右键 → 喂给奶蛙'
        : '奶蛙 · 想删点东西？右键我开启菜单',
    )
  }
}

function createTray(image) {
  if (tray) return
  trayImage = image
  tray = new Tray(image.resize({ width: 16, height: 16 }))
  tray.setToolTip('奶蛙 · 想删点东西？')
  tray.setContextMenu(buildTrayMenu())
  tray.on('click', () => {
    if (!petWin) return
    petWin.isVisible() ? petWin.hide() : petWin.showInactive()
  })
  refreshTray()
}

// ---------- IPC ----------
ipcMain.handle('pet:cursor-local', () => {
  if (!petWin) return { x: 120, y: 150 }
  const pt = screen.getCursorScreenPoint()
  const b = petWin.getBounds()
  return { x: pt.x - b.x, y: pt.y - b.y }
})

ipcMain.handle('pet:screen', () => screen.getPrimaryDisplay().workAreaSize)

ipcMain.on('pet:ready-to-ask', () => { log('ready-to-ask'); showBubble() })
ipcMain.on('pet:done', () => resetFeed())

ipcMain.on('pet:cutout', (_e, dataUrl) => {
  try {
    const img = nativeImage.createFromDataURL(dataUrl)
    if (!tray) createTray(img)
  } catch (_) {}
})

// 拖动：只记录「窗口左上角 - 按下点」的偏移，之后按光标绝对坐标跟随。
// 这样即使光标移出窗口，指针捕获仍能继续派发事件，不会中途丢。
let dragOffset = null

ipcMain.on('pet:drag-begin', (_e, pt) => {
  if (!petWin || petWin.isDestroyed() || !pt) return
  const [wx, wy] = petWin.getPosition()
  dragOffset = { dx: wx - Math.round(pt.x), dy: wy - Math.round(pt.y) }
})

ipcMain.on('pet:drag-move', (_e, pt) => {
  if (!dragOffset || !petWin || petWin.isDestroyed() || !pt) return
  petWin.setPosition(
    Math.round(dragOffset.dx + pt.x),
    Math.round(dragOffset.dy + pt.y),
  )
})

ipcMain.on('pet:drag-end', () => { dragOffset = null })

ipcMain.on('bubble:confirm', () => { log('confirm'); doTrash() })
ipcMain.on('bubble:cancel', () => cancelFeed())

ipcMain.on('pet:drop-file', (_e, filePath) => {
  if (!filePath) return
  if (current) return
  startFeedFromDrop(filePath)
})

async function startFeedFromDrop(filePath) {
  let stat
  try {
    stat = fs.statSync(filePath)
  } catch (_) {
    return
  }
  const name = path.basename(filePath) || filePath
  let icon = null
  try {
    const ni = await app.getFileIcon(filePath, { size: 'large' })
    icon = ni.toDataURL()
  } catch (_) {}

  const pt = screen.getCursorScreenPoint()
  const b = petWin.getBounds()
  const target = {
    x: clamp(pt.x - b.x, 60, 180),
    y: clamp(pt.y - b.y, 34, PET_H - 76),
  }

  current = { path: filePath, name, isDir: stat.isDirectory(), size: stat.size, icon }

  petWin.webContents.send('feed:arrived', { target, name, icon, isDir: current.isDir })
  await sleep(ASK_DELAY)
  if (!current) return
  petWin.webContents.send('feed:ask')
  showBubble()
}

ipcMain.handle('pet:window-bounds', () => (petWin ? petWin.getBounds() : null))

// ---------- 设置与右键集成 ----------
function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json')
}

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
  } catch (_) {
    return null
  }
}

function saveSettings(patch) {
  const next = { ...(loadSettings() || {}), ...patch }
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true })
    fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2))
  } catch (err) {
    log('saveSettings failed', String(err))
  }
  return next
}

function notifyOnce() {
  try {
    const { Notification } = require('electron')
    if (!Notification.isSupported()) return
    new Notification({
      title: '奶蛙已经就位',
      body: '选中文件 → 右键 → 喂给奶蛙。Win11 在「显示更多选项」里，也可以走 右键 → 发送到。',
    }).show()
  } catch (_) {}
}

async function ensureIntegration() {
  const s = loadSettings()

  // 首次运行：直接装好，省得用户还要去托盘里找开关
  if (s === null) {
    const r = await shellMenu.register()
    saveSettings({ integration: true })
    log('first-run register', JSON.stringify({
      ok: r.ok,
      reg: r.reg.ok,
      send: r.send.ok,
      regOut: r.reg.out,
      command: shellMenu.commandFor(),
    }))
    if (r.ok) notifyOnce()
    return
  }

  if (s.integration === false) return

  // 之前开过，但可能被系统清理或换了 exe 路径，补回来
  const reg = await shellMenu.isRegistered()
  const send = shellMenu.isSendToRegistered()
  if (!reg || !send) {
    const r = await shellMenu.register()
    log('re-register', JSON.stringify({ ok: r.ok, reg: r.reg.ok, send: r.send.ok }))
  }
}

// ---------- 启动 ----------
app.whenReady().then(async () => {
  app.setAppUserModelId('com.naiwa.eater')
  createPetWindow()

  const first = parseFeedArgv(process.argv)
  if (first) enqueueFeed(first)

  try {
    await ensureIntegration()
  } catch (err) {
    log('ensureIntegration failed', String(err))
  }
  try {
    await refreshTray()
  } catch (err) {
    log('refreshTray failed', String(err))
  }
})

app.on('window-all-closed', (e) => {
  // 注意：这个事件在 Electron 里不保证带事件对象，别对 e 做任何假设。
  // 托盘常驻，不随窗口关闭退出 —— 只要不调 app.quit() 就不会退。
  if (e && typeof e.preventDefault === 'function') e.preventDefault()
  log('window-all-closed (stay alive)')
})

app.on('before-quit', () => log('before-quit'))
app.on('will-quit', () => log('will-quit'))

process.on('uncaughtException', (err) => {
  // 打包版没有控制台，必须写进日志文件，否则崩溃是"无声"的
  log('uncaught', (err && err.stack) || String(err))
})

process.on('unhandledRejection', (err) => {
  log('unhandledRejection', (err && err.stack) || String(err))
})
