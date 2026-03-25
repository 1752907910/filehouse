import { app, BrowserWindow, ipcMain, dialog, Menu, session, webContents } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { BrowserInstanceManager } from './browserInstanceManager'
import { ConfigFileManager } from './configFileManager'
import { FileWriteQueue } from './fileWriteQueue'
import { ModuleRegistry } from './tasks/ModuleRegistry'
import { GlobalContext } from './tasks/GlobalContext'
import { ScriptStore } from './tasks/ScriptStore'
import { TaskRunner } from './tasks/TaskRunner'
import { TaskScheduler } from './tasks/TaskScheduler'
import { ALL_MODULES } from './modules/index'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// 开发时：项目根目录（方便直接查看文件）
// 生产时：userData 目录（避免写入只读的 asar 包）
const isDev = !!process.env['VITE_DEV_SERVER_URL']
const appRoot = isDev
  ? path.join(__dirname, '..')
  : app.getPath('userData')

process.env.APP_ROOT = appRoot

// 全局兜底：捕获未处理异常，避免主进程崩溃
process.on('uncaughtException', (e) => {
  // render frame 销毁是正常的页面生命周期事件，静默忽略
  if (String(e).includes('Render frame was disposed')) return
  console.error('[uncaughtException]', e)
})

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(__dirname, '..')          // app.asar 根
export const RENDERER_DIST = path.join(__dirname, '../dist') // app.asar/dist

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(appRoot, 'public')
  : RENDERER_DIST

const browserManager = new BrowserInstanceManager(process.env.APP_ROOT)
const configManager = new ConfigFileManager(process.env.APP_ROOT)
const moduleRegistry = new ModuleRegistry()

// ── 注册内置模块 ──────────────────────────────────────────────────────────────
for (const m of ALL_MODULES) moduleRegistry.register(m)

const globalCtx = new GlobalContext(browserManager, moduleRegistry, configManager)
const scriptStore = new ScriptStore(process.env.APP_ROOT)
const taskRunner = new TaskRunner(globalCtx)
const taskScheduler = new TaskScheduler(taskRunner, scriptStore)

let win: BrowserWindow | null
let debugWin: BrowserWindow | null = null

// ── Idle suspend ──────────────────────────────────────────────────────────────
const IDLE_SUSPEND_MS = 20 * 60 * 1000 // 20分钟无操作后挂起
let idleTimer: ReturnType<typeof setTimeout> | null = null

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    console.log('[ActivityManager] 20分钟无任务，挂起所有 webContents')
    browserManager.suspendAll()
  }, IDLE_SUSPEND_MS)
}

function registerIpcHandlers() {
  // Wire manager → renderer push (main window + debug window)
  browserManager.onSnapshot = (snap) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('context:stateChanged', snap)
    }
    if (debugWin && !debugWin.isDestroyed()) {
      debugWin.webContents.send('context:stateChanged', snap)
    }
  }

  // ── Instance commands ──────────────────────────────────────────────────────
  ipcMain.handle('browser:createInstance', () => browserManager.createInstance())
  ipcMain.handle('browser:closeInstance', (_e, instanceId: string) => browserManager.closeInstance(instanceId))
  ipcMain.handle('browser:renameInstance', (_e, instanceId: string, name: string) => browserManager.renameInstance(instanceId, name))
  ipcMain.handle('browser:setActiveInstance', (_e, instanceId: string) => browserManager.setActiveInstance(instanceId))

  // ── Page commands ──────────────────────────────────────────────────────────
  ipcMain.handle('browser:createPage', (_e, instanceId: string) => browserManager.createPage(instanceId))
  ipcMain.handle('browser:closePage', (_e, instanceId: string, pageId: string) => browserManager.closePage(instanceId, pageId))
  ipcMain.handle('browser:setActivePage', (_e, instanceId: string, pageId: string) => browserManager.setActivePage(instanceId, pageId))

  // ── WebContents / navigation ───────────────────────────────────────────────
  ipcMain.handle('browser:registerWebContents', (_e, instanceId: string, pageId: string, wcId: number) => {
    browserManager.registerWebContents(instanceId, pageId, wcId)
  })
  ipcMain.handle('browser:navigate', async (_e, instanceId: string, pageId: string, url: string) => {
    // webContents 可能还未注册（webview 尚未触发 dom-ready），最多等 5 秒
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      try {
        browserManager.navigate(instanceId, pageId, url)
        return
      } catch (e: any) {
        if (e?.name === 'PageNotReadyError') {
          await new Promise(r => setTimeout(r, 100))
          continue
        }
        throw e
      }
    }
    // 超时后最后尝试一次，让错误正常抛出
    browserManager.navigate(instanceId, pageId, url)
  })
  ipcMain.handle('browser:executeJs', (_e, instanceId: string, pageId: string, code: string) => {
    return browserManager.executeJs(instanceId, pageId, code)
  })

  // ── Page state updates from webview events ─────────────────────────────────
  ipcMain.on('browser:updatePageState', (_e, instanceId: string, pageId: string, patch: { title?: string; url?: string }) => {
    browserManager.updatePageState(instanceId, pageId, patch)
  })

  // ── Context bootstrap ──────────────────────────────────────────────────────
  ipcMain.handle('context:load', () => browserManager.loadPersistedContexts())

  // ── Debug window ───────────────────────────────────────────────────────────
  ipcMain.handle('debug:openWindow', () => {
    if (debugWin && !debugWin.isDestroyed()) { debugWin.focus(); return }
    debugWin = new BrowserWindow({
      width: 900, height: 650, title: 'Debug',
      webPreferences: { preload: path.join(__dirname, 'preload.mjs') },
    })
    debugWin.on('closed', () => { debugWin = null })
    if (VITE_DEV_SERVER_URL) {
      debugWin.loadURL(`${VITE_DEV_SERVER_URL}#debug`)
    } else {
      debugWin.loadFile(path.join(RENDERER_DIST, 'index.html'), { hash: 'debug' })
    }
  })

  ipcMain.on('debug:consoleLog', (_e, payload: unknown) => {
    if (debugWin && !debugWin.isDestroyed()) debugWin.webContents.send('debug:consoleLog', payload)
  })

  ipcMain.handle('debug:getSnapshot', () => browserManager.getSnapshot())

  ipcMain.handle('debug:openDevTools', (_e, instanceId: string, pageId: string) => {
    const wcId = browserManager.getWebContentsId(instanceId, pageId)
    if (wcId == null) return
    const wc = webContents.fromId(wcId)
    wc?.openDevTools({ mode: 'detach' })
  })

  ipcMain.handle('debug:openMainDevTools', () => {
    win?.webContents.openDevTools({ mode: 'detach' })
  })

  // ── Config ─────────────────────────────────────────────────────────────────
  ipcMain.handle('config:load', () => configManager.load())
  ipcMain.handle('config:save', (_e, data: unknown) => {
    const d = data as Record<string, Record<string, unknown>>
    configManager.save(d)
    globalCtx.notifyConfigUpdated(d)
  })

  // ── Dialog ─────────────────────────────────────────────────────────────────
  ipcMain.handle('dialog:openFile', async (_e, options: Electron.OpenDialogOptions) => {
    const result = await dialog.showOpenDialog(win!, { properties: ['openFile'], ...options })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('dialog:openFiles', async (_e, options: Electron.OpenDialogOptions) => {
    const result = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], ...options })
    return result.canceled ? [] : result.filePaths
  })

  // ── Task engine ────────────────────────────────────────────────────────────

  // 日志批量推送：缓冲 16ms 内的日志，一次性发送，避免高频 IPC 阻塞主进程
  let logBuffer: import('./tasks/types').LogEntry[] = []
  let logFlushTimer: ReturnType<typeof setTimeout> | null = null

  function flushLogs() {
    logFlushTimer = null
    if (logBuffer.length === 0) return
    const batch = logBuffer
    logBuffer = []
    const wins = BrowserWindow.getAllWindows()
    for (const w of wins) {
      if (!w.isDestroyed()) w.webContents.send('task:logBatch', batch)
    }
  }

  taskRunner.onLog = (entry) => {
    logBuffer.push(entry)
    if (!logFlushTimer) logFlushTimer = setTimeout(flushLogs, 16)
  }

  taskRunner.onDone = (result) => {
    // done 前先 flush 剩余日志，保证顺序
    flushLogs()
    const wins = BrowserWindow.getAllWindows()
    for (const w of wins) {
      if (!w.isDestroyed()) w.webContents.send('task:executionDone', result)
    }
  }

  ipcMain.handle('task:runScript', (_e, script) => {
    browserManager.resumeAll()  // 任务开始前唤醒所有 webContents
    resetIdleTimer()             // 重置空闲计时器
    return taskRunner.run(script)
  })
  ipcMain.handle('task:stopScript', (_e, scriptId: string) => taskRunner.stop(scriptId))
  ipcMain.handle('task:stopAll', () => taskRunner.stopAll())
  ipcMain.handle('browser:resumeAll', () => { browserManager.resumeAll(); resetIdleTimer() })
  ipcMain.handle('browser:suspendAll', () => { browserManager.suspendAll() })
  ipcMain.handle('task:getScripts', () => scriptStore.loadAll())
  ipcMain.handle('task:saveScript', (_e, script) => scriptStore.saveScript(script))
  ipcMain.handle('task:deleteScript', (_e, id: string) => scriptStore.deleteScript(id))
  ipcMain.handle('task:getModules', () =>
    moduleRegistry.getAll().map(m => ({
      id: m.id,
      name: m.name,
      description: m.description,
      params: m.params,
      moduleType: m.moduleType,
      buttonLabel: m.buttonLabel,
      buttonIcon: m.buttonIcon,
      group: m.group,
      calls: m.calls,
    }))
  )
  ipcMain.handle('task:getSchedules', () => taskScheduler.getAll())
  ipcMain.handle('task:saveSchedule', (_e, config) => taskScheduler.addSchedule(config))
  ipcMain.handle('task:removeSchedule', (_e, id: string) => taskScheduler.removeSchedule(id))
  ipcMain.handle('task:toggleSchedule', (_e, id: string, enabled: boolean) => {
    if (enabled) taskScheduler.enableSchedule(id)
    else taskScheduler.disableSchedule(id)
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: path.join(process.env.VITE_PUBLIC, 'electron-vite.svg'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      webviewTag: true,
    },
  })

  // 窗口获得焦点时自动恢复所有 webContents（防止 suspend 后无法操作）
  win.on('focus', () => {
    browserManager.resumeAll()
    resetIdleTimer()
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

// 退出前：先 flush 所有防抖管理器，再 drain 队列，确保数据不丢失
let isQuitting = false
app.on('before-quit', async (e) => {
  if (isQuitting) return  // 第二次进来直接放行，让 app 正常退出
  e.preventDefault()
  isQuitting = true
  try {
    await Promise.all([
      configManager.flush(),
      browserManager.flush(),
      taskScheduler.flush(),
    ])
    await FileWriteQueue.instance.drain()
  } catch (err) {
    console.error('[before-quit] flush error:', err)
  }
  app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.whenReady().then(() => {
  // Remove the native menu bar (File, Edit, View...)
  Menu.setApplicationMenu(null)

  // 禁用音频，消除 MojoAudioOutputIPC 报错噪音
  app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess')
  app.commandLine.appendSwitch('mute-audio')

  // 开启远程调试端口，供 Playwright CDP 连接
  app.commandLine.appendSwitch('remote-debugging-port', '9222')

  const chromeVersion = process.versions.chrome
  const normalUA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`

  function applyUA(s: Electron.Session) {
    s.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders['User-Agent'] = normalUA
      callback({ requestHeaders: details.requestHeaders })
    })
  }

  // 拦截非 http/https 协议导航，阻止系统弹出"选择应用打开"对话框
  // 覆盖 bytedance://、intent://、weixin:// 等自定义协议
  function blockNonHttpProtocols(s: Electron.Session) {
    s.setPermissionRequestHandler((_wc, permission, callback) => {
      // 只放行常规权限，其余一律拒绝
      const allowed = ['notifications', 'media', 'geolocation', 'clipboard-read', 'clipboard-sanitized-write']
      callback(allowed.includes(permission))
    })
  }

  // Apply to default session (main window)
  applyUA(session.defaultSession)
  blockNonHttpProtocols(session.defaultSession)

  // Apply to every new persist:xxx session created by webview partitions
  app.on('session-created', (s) => {
    applyUA(s)
    blockNonHttpProtocols(s)
  })

  // 全局拦截所有 webContents 的 will-navigate，非 http/https 直接阻止
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', (e, url) => {
      try {
        const protocol = new URL(url).protocol
        if (protocol !== 'http:' && protocol !== 'https:') {
          e.preventDefault()
        }
      } catch {
        e.preventDefault()
      }
    })

    // 拦截所有新窗口请求（window.open、target=_blank、a标签等）
    // 将 http/https 链接转发到对应实例的新标签页，其余丢弃
    wc.setWindowOpenHandler(({ url }) => {
      try {
        const protocol = new URL(url).protocol
        if (protocol !== 'http:' && protocol !== 'https:') return { action: 'deny' }
      } catch {
        return { action: 'deny' }
      }

      // 找到这个 webContents 属于哪个实例/页面
      const snap = browserManager.getSnapshot()
      let targetInstanceId: string | null = null
      for (const ctx of snap.contexts) {
        for (const page of ctx.pages) {
          const wcId = browserManager.getWebContentsId(ctx.instanceId, page.id)
          if (wcId === wc.id) {
            targetInstanceId = ctx.instanceId
            break
          }
        }
        if (targetInstanceId) break
      }

      if (targetInstanceId) {
        // 异步创建新页面并导航
        setImmediate(async () => {
          try {
            const newPageId = browserManager.createPage(targetInstanceId!)
            // navigate handler 有重试逻辑，最多等 5 秒
            const deadline = Date.now() + 8000
            while (Date.now() < deadline) {
              try {
                browserManager.navigate(targetInstanceId!, newPageId, url)
                break
              } catch {
                await new Promise(r => setTimeout(r, 150))
              }
            }
          } catch (err) {
            console.error('[WindowOpenHandler] 创建新页面失败:', err)
          }
        })
      }

      return { action: 'deny' } // 始终阻止弹出新窗口
    })
  })

  registerIpcHandlers()
  taskScheduler.start()
  createWindow()
  resetIdleTimer() // 启动时开始计时，防止从未执行任务时 suspend 无法恢复
})
