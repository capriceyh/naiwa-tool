'use strict'

const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('naiwa', {
  // Electron 32+ 已移除 File.path，必须走 webUtils
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch (_) {
      return ''
    }
  },
  on: (channel, cb) => {
    const allowed = [
      'feed:begin',
      'feed:arrived',
      'feed:ask',
      'feed:gulp',
      'feed:deny',
      'bubble:data',
    ]
    if (!allowed.includes(channel)) return
    ipcRenderer.on(channel, (_e, payload) => cb(payload))
  },
  send: (channel, payload) => {
    const allowed = [
      'pet:ready-to-ask',
      'pet:done',
      'pet:cutout',
      'pet:drop-file',
      'pet:drag-begin',
      'pet:drag-move',
      'pet:drag-end',
      'bubble:confirm',
      'bubble:cancel',
    ]
    if (!allowed.includes(channel)) return
    ipcRenderer.send(channel, payload)
  },
  invoke: (channel, payload) => {
    const allowed = ['pet:cursor-local', 'pet:screen', 'pet:window-bounds']
    if (!allowed.includes(channel)) return Promise.resolve(null)
    return ipcRenderer.invoke(channel, payload)
  },
})
