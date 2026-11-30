'use strict'

// 右键集成。两条路并行，因为 Win11 会把 HKCU\*\shell 折叠进「显示更多选项」：
//   1) 注册表 HKCU\Software\Classes\*\shell  —— 传统右键菜单 / 文件夹
//   2) 「发送到」快捷方式                    —— 任何 Windows 版本都是一级可见
// 全部只动 HKCU 和用户自己的 SendTo 目录，不需要管理员权限，可完整卸载。
const { execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { app } = require('electron')

const MENU_KEY = 'NaiwaEat'
const LABEL = '喂给奶蛙'
const LNK_NAME = '喂给奶蛙.lnk'

function commandFor() {
  const exe = process.execPath
  if (app.isPackaged) return `"${exe}" --feed "%1"`
  return `"${exe}" "${app.getAppPath()}" --feed "%1"`
}

// 不走 reg.exe：某些环境（含沙箱/安全策略）会把 reg.exe 直接拉黑，
// 而 .NET 的 RegistryKey 属于进程内调用，不依赖外部程序，且路径里的 * 不会被当通配符展开。
function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`
}

const REG_PS_HEAD = `$ErrorActionPreference='Stop'; $k=[Microsoft.Win32.Registry]::CurrentUser`

async function registerRegistry() {
  const exe = psQuote(process.execPath)
  const cmd = psQuote(commandFor())
  const label = psQuote(LABEL)
  const script = [
    REG_PS_HEAD,
    `foreach ($t in @('*','Directory')) {`,
    `  $p = 'Software\\Classes\\' + $t + '\\shell\\${MENU_KEY}'`,
    `  $b = $k.CreateSubKey($p)`,
    `  $b.SetValue('', ${label})`,
    `  $b.SetValue('Icon', ${exe})`,
    `  $b.SetValue('MultiSelectModel', 'Single')`,
    `  $c = $k.CreateSubKey($p + '\\command')`,
    `  $c.SetValue('', ${cmd})`,
    `  $b.Close(); $c.Close()`,
    `}`,
    `Write-Output 'ok'`,
  ].join('; ')
  return runPS(script)
}

async function unregisterRegistry() {
  const script = [
    REG_PS_HEAD,
    `foreach ($t in @('*','Directory')) {`,
    `  try { $k.DeleteSubKeyTree('Software\\Classes\\' + $t + '\\shell\\${MENU_KEY}', $false) } catch {}`,
    `}`,
    `Write-Output 'ok'`,
  ].join('; ')
  return runPS(script)
}

function runPS(script) {
  return new Promise((resolve) => {
    try {
      const enc = Buffer.from(script, 'utf16le').toString('base64')
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
        { windowsHide: true, timeout: 12000 },
        (err, stdout, stderr) => resolve({ ok: !err, out: (stdout || '') + (stderr || '') }),
      )
    } catch (err) {
      resolve({ ok: false, out: String((err && err.message) || err) })
    }
  })
}

function sendToDir() {
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(base, 'Microsoft', 'Windows', 'SendTo')
}

function lnkPath() {
  return path.join(sendToDir(), LNK_NAME)
}

async function registerSendTo() {
  const q = (s) => s.replace(/'/g, "''")
  const script = [
    `$ErrorActionPreference='Stop'`,
    `$d='${q(sendToDir())}'`,
    `if (!(Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }`,
    `$ws=New-Object -ComObject WScript.Shell`,
    `$s=$ws.CreateShortcut('${q(lnkPath())}')`,
    `$s.TargetPath='${q(process.execPath)}'`,
    `$s.WorkingDirectory='${q(path.dirname(process.execPath))}'`,
    `$s.IconLocation='${q(process.execPath)},0'`,
    `$s.Description='把文件交给奶蛙吞掉'`,
    `$s.Save()`,
    `Write-Output 'ok'`,
  ].join('; ')
  return runPS(script)
}

async function unregisterSendTo() {
  const script = `if (Test-Path '${lnkPath().replace(/'/g, "''")}') { Remove-Item '${lnkPath().replace(/'/g, "''")}' -Force; Write-Output 'removed' } else { Write-Output 'none' }`
  return runPS(script)
}

async function isRegistered() {
  const script = [
    REG_PS_HEAD,
    `$r = $k.OpenSubKey('Software\\Classes\\*\\shell\\${MENU_KEY}\\command')`,
    `if ($r -ne $null) { Write-Output ('CMD=' + $r.GetValue('')) } else { Write-Output 'MISSING' }`,
  ].join('; ')
  const res = await runPS(script)
  if (!res.ok) return false
  const m = res.out.match(/CMD=(.*)/)
  if (!m) return false
  // 必须和当前 exe 路径一致：换了位置 / 之前写过别的路径都要重写
  return m[1].trim().toLowerCase() === commandFor().trim().toLowerCase()
}

function isSendToRegistered() {
  try {
    return fs.existsSync(lnkPath())
  } catch (_) {
    return false
  }
}

async function register() {
  const reg = await registerRegistry()
  const send = await registerSendTo()
  return { ok: reg.ok || send.ok, reg, send }
}

async function unregister() {
  const reg = await unregisterRegistry()
  const send = await unregisterSendTo()
  return { ok: reg.ok || send.ok, reg, send }
}

module.exports = {
  commandFor,
  register,
  unregister,
  isRegistered,
  isSendToRegistered,
  lnkPath,
  LABEL,
}
