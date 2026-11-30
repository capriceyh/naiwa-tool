# 奶蛙吃文件 · NaiwaEater

> 奶蛙桌面小工具

一只住在 Windows 桌面上的奶蛙。你想删文件的时候喊它一声，它会从屏幕边缘跑过来，指着那个文件问你「我要吞掉它」，你点头，它一口吞进**回收站**，然后捧着肚子狂笑。

![奶蛙的五个状态：待机、跑过来、指着它、吞下去、捧腹大笑](docs/preview.png)

- Electron 桌面应用，透明无边框窗口常驻桌面
- 全程只调 `shell.trashItem`，**文件永远可以还原**，不碰永久删除
- 除了右键集成写了一点 HKCU 注册表，不联网、不装服务、不要管理员权限

## 快速开始

### 用安装包（推荐）

```
release/NaiwaEater-1.0.0-setup.exe
```

双击安装，装到当前用户目录（`%LOCALAPPDATA%\Programs\NaiwaEater`），**不需要管理员权限**，也不写系统级注册表。会建好开始菜单项和桌面快捷方式，并在「设置 → 应用」里登记卸载项。

卸载时会自动清掉它写进 HKCU 的右键菜单和「发送到」快捷方式，不会留下指向空文件的死入口。

> 安装包没有代码签名，首次运行 Windows 可能弹「已保护你的电脑」，点 **更多信息 → 仍要运行** 即可。

### 用绿色免安装版

```
dist/NaiwaEater-build/NaiwaEater.exe
```

解压即用，首次启动会自动装好右键入口。

> ⚠️ **别把 `NaiwaEater.exe` 从目录里单独拷出去**。它是改名后的 `electron.exe`，只是加载器，启动时需要在同级目录找到 `icudtl.dat`、`*.pak`、`locales/`、`resources/` 和几个 DLL。缺了会瞬间退出，日志里是 `Invalid file descriptor to ICU data received`。要分发就整个目录压成 zip。

### 从源码跑

```bash
npm install
npm start            # 开发模式
npm run pack         # 绿色版：打包成 dist/NaiwaEater-build/
npm run installer    # 安装包：electron-builder 产出 release/*-setup.exe
npm run icon         # 由待机帧重新生成 build/icon.png
npm run shot         # 离屏渲染各状态到 _state-*.png，用来验证动画
npm run preview      # 重新生成 docs/preview.png
```

> 如果当前 shell 里带着 `ELECTRON_RUN_AS_NODE=1`（部分 IDE / 终端管理器会注入），Electron 会被当成 Node 运行，窗口不会出现。启动前先 `unset ELECTRON_RUN_AS_NODE`。

## 两种喂法

**一、直接拖过去**

把文件或文件夹拖到奶蛙身上，它会张嘴等着，松手就进入确认。

**二、右键 / 发送到**

首次启动自动装好两条入口，不用手动配置：

| 入口 | 位置 | 说明 |
| --- | --- | --- |
| 发送到 | 右键 → 发送到 → 喂给奶蛙 | 推荐，所有 Windows 版本都是一级可见 |
| 右键菜单 | 右键 → 喂给奶蛙 | Win11 默认折叠进「显示更多选项」，也可以 `Shift + F10` 调出完整菜单 |

两条都装不上时，右键托盘图标可以手动开关，勾选状态实时反映注册表实况。

确认气泡出现后有 **3.2 秒**倒计时，什么都不做也会自动吞掉；后悔就点「算了」（或按 `Esc`），回车则是立刻吞。

## 交互流程

```
拖入 / 右键 / 发送到
        │
        ▼
  跑过来（walk）──► 指着文件（point）──► 等你点头（ask）
        │                                    │
        │                            ┌───────┴────────┐
        │                        算了 │                │ 确认 / 超时
        │                            ▼                ▼
        └────────────────────── 摇头离开（deny）   吞下去（gulp）
                                                     │
                                          shell.trashItem
                                                     │
                                                     ▼
                                            捧腹大笑（laugh）──► 待机（idle）
```

## 安全边界

| 你以为它会做的事 | 它实际做的事 |
| --- | --- |
| 确认删除 | 调用系统回收站 `shell.trashItem`，**文件随时可还原** |
| 永久删除 | 不做。不走 `unlink`，不碰 `$Recycle.Bin` 之外的任何路径 |
| 注册表 | 只写 `HKCU\Software\Classes\{*,Directory}\shell`，可一键卸载 |
| 发送到 | 只在 `%APPDATA%\Microsoft\Windows\SendTo` 放一个快捷方式 |
| 网络 | 一个请求都不发，没有遥测、没有自更新 |

写注册表走的是 PowerShell 进程内的 `.NET RegistryKey`，**不调用 `reg.exe`** —— 部分环境（企业策略 / 安全软件 / 沙箱）会把 `reg.exe` 直接拉黑，那样右键菜单就永远装不上。

## 动画与素材

角色设定：平时站着微笑、双手放肚子上；只有吞完文件才切成捧腹大笑，笑完自动恢复。

| 状态 | 条带 | 帧数 | 触发时机 |
| --- | --- | --- | --- |
| `idle` | `strip-idle.png` | 6 | 常态呼吸循环 |
| `walk` | `strip-walk-l/r.png` | 8 | 从屏幕边缘走到文件旁，按方向切换左右 |
| `point` | `strip-wave.png` | 4 | 抬手挥一下，停住指向文件 |
| `ask` | `strip-wave.png` | 4 | 保持举手，等确认 |
| `gulp` | `strip-squat.png` | 8 | 蹲下吞掉文件的那一刻 |
| `laugh` | `strip-laugh.png` | 5 | 吞成功后捧腹大笑 |
| `deny` | `failed.png` | 1 张 | 你点了「算了」，摇头 |

所有条带都是**横向单行精灵图**，单帧 192×208，靠 CSS `steps()` 做帧动画，不用 JS 逐帧循环。素材里没有「指」这个动作，只有招手 —— 所以指着文件时是把招手帧镜像过来，再配一个 SVG 箭头。

## 目录结构

```
src/
  main.js                主进程：窗口、定位、喂食编排、托盘、单实例
  preload.js             IPC 白名单桥（只放行明确列出的 channel）
  shell-menu.js          右键菜单 + 发送到（HKCU 可逆写入）
  renderer/
    pet.html/css/js      奶蛙本体：精灵图状态机、文件幽灵、拖拽接收
    bubble.html/css/js   确认气泡：倒计时进度条
    img/                 运行时条带图（打包只需要这一层）
assets/
  source/                素材来源：原始表情包 + 8×9 源精灵表
build/
  icon.png               应用图标（tools/make-icon.js 生成，打包时转 ico）
  installer.nsh          卸载钩子：清 HKCU 右键菜单 + SendTo 快捷方式
docs/
  preview.png            README 效果图（tools/preview.js 生成）
release/                 electron-builder 产物（安装包）
tools/                   素材与打包工具，见下
```

## 工具链

素材从一张 8×9 的源精灵表出发，经过「切片 → 抠图 → 拼条带」变成可用的 CSS 帧动画。

| 工具 | 用途 |
| --- | --- |
| `tools/slice-sheet.js` | 把源精灵表切成缩略图总览，肉眼确认每一帧是什么动作 |
| `tools/zoom-cells.js` | 放大指定帧范围，原尺寸排列 |
| `tools/cut-strip.js` | 从精灵表裁出一段连续帧，拼成一条横向条带 |
| `tools/prep.js` | 抠图：从四边泛洪去掉背景，裁到 alpha 边界并补 5.5% 留白 |
| `tools/clean-shadow.py` | 清掉 AI 生成帧残留的地面投影（按「中性浅白」判定，不误伤肚皮） |
| `tools/fit-frame.py` | 把新生成的大笑帧归一化到与既有素材一致的规格 |
| `tools/sheet.js` | 把素材目录拼成联系表，一次看清所有候选图 |
| `tools/preview.js` | 离屏渲染五个关键状态，生成 README 效果图 |
| `tools/shot-state.js` | 离屏渲染各状态，验证动画 |
| `tools/pack.js` | 本地打包：复用 `node_modules/electron/dist`，不联网 |

用法示例：

```bash
npx electron tools/cut-strip.js 12 17 src/renderer/img/strip-laugh.png
npx electron tools/prep.js assets/source/raw.png
npx electron tools/slice-sheet.js
```

## 几个实现上的坑

- **窗口定位**：透明窗口固定 240×300，走到文件旁边时用「光标坐标 − 锚点偏移」反推落位；被屏幕边缘夹住后，再用实际窗口坐标回算光标在窗口内的位置，否则「文件幽灵」会飘到窗外。
- **单实例**：右键菜单每次都会拉起一个新进程，所以 `requestSingleInstanceLock()` 之后立刻 `return`，第二个实例只把路径通过 `second-instance` 事件转交给主实例然后退出 —— 不 return 会重复建窗口、抢日志、连删两次。
- **取文件路径**：Electron 32+ 已移除 `File.path`，必须走 `webUtils.getPathForFile`。
- **托盘常驻**：`window-all-closed` 里不退出，否则关掉窗口进程就没了；打包版没有控制台，崩溃统一写进 `naiwa.log`，不然是「无声」的。
- **多显示器 / 高 DPI**：所有坐标都夹在当前显示器 `workArea` 内，并按 `scaleFactor` 处理。
- **打包后日志位置**：asar 里的 `app` 目录是只读的，日志不能写在程序目录，`app.isPackaged` 时改写到 `userData/naiwa.log`（即 `%APPDATA%\NaiwaEater\naiwa.log`）。

## 打安装包

```bash
npm run installer
```

几条踩过的坑，改配置前先看一眼：

- **复用本地 Electron**：默认会去 GitHub 下 Electron 二进制，被墙或内网会一直挂着。`-c.electronDist=node_modules/electron/dist` 直接复用已装的 Electron，零下载。
- **工具链镜像**：`winCodeSign` / `nsis` / `7zip` 从 GitHub Releases 拉，国内同样会卡。设 `ELECTRON_BUILDER_BINARIES_MIRROR=https://cdn.npmmirror.com/binaries/electron-builder-binaries/` 走国内镜像（Node 不认 `HTTP_PROXY`，所以**设代理环境变量没用**）。
- **`installerIcon` 只能是 `.ico`**：给 PNG 会报 `invalid icon file`，接着连锁报 `Error in macro MUI_INTERFACE`，看着像 NSIS 坏了，其实只是图标格式。现在不指定，让 electron-builder 用 `win.icon` 自动转好的 ico。
- **输出目录别放被监听的路径**：`app.asar` 刚写完可能被文件监听/杀软短暂锁住，导致下次构建 `EBUSY: resource busy or locked`。换 `directories.output` 到工作区外即可。

## 已知限制

- 只支持 Windows（注册表集成和 `SendTo` 都是 Windows 的东西）
- 一次只吃一个文件；右键菜单通过 `MultiSelectModel=Single` 限制为单选
- 托盘里的「右键菜单」和「发送到」两个开关目前是联动的（都调用同一个注册 / 卸载）

## 素材与版权

代码以 [MIT](LICENSE) 协议开源，署名与素材例外见 [NOTICE](NOTICE)。

形象素材抓自公开表情包站点，属于网友对「奶龙」IP 的 AI 二创迷因「奶蛙」，**无官方授权**，不在 MIT 覆盖范围内 —— 仅作个人桌面使用，请勿商用或二次分发。
