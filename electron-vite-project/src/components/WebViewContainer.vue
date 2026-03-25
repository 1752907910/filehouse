<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { useBrowserInstanceStore } from '../stores/browserInstanceStore'
import { IPC } from '../types/ipc'

const store = useBrowserInstanceStore()

const allPages = computed(() =>
  store.instances.flatMap((inst) =>
    inst.pages.map((page) => ({ ...page, instanceId: inst.id }))
  )
)

const activeKey = computed(() => {
  const inst = store.activeInstance
  if (!inst?.activePageId) return null
  return `${inst.id}::${inst.activePageId}`
})

function pageKey(instanceId: string, pageId: string) {
  return `${instanceId}::${pageId}`
}

// Track pages that have been initialized (registered + initial nav done)
const initializedPages = new Set<string>()

async function onWebviewMounted(el: Element | null, instanceId: string, pageId: string) {
  if (!el) return
  const wv = el as Electron.WebviewTag

  // 等待 webview dom-ready：轮询 getWebContentsId 直到返回有效值
  // dom-ready 可能在 ref 回调前已触发，所以不能单纯依赖事件监听
  await nextTick()
  await new Promise<void>((resolve) => {
    const wvAny = wv as any
    const check = () => {
      try {
        const id = wvAny.getWebContentsId?.()
        if (typeof id === 'number' && id !== -1) { resolve(); return }
      } catch { /* 还没 ready，继续等 */ }
      setTimeout(check, 50)
    }
    // 同时监听 dom-ready 事件作为触发器
    wv.addEventListener('dom-ready', () => resolve())
    check()
  })

  // Register webContentsId — main process needs this before any navigate call
  const wcId = (wv as unknown as { getWebContentsId(): number }).getWebContentsId()
  await window.ipcRenderer.invoke(IPC.BROWSER_REGISTER_WEBCONTENTS, instanceId, pageId, wcId)

  // Initial navigation: only once per page
  // 优先消费 new-window 拦截时暂存的 URL，否则用 manager 快照里的 URL
  const key = pageKey(instanceId, pageId)
  if (!initializedPages.has(key)) {
    initializedPages.add(key)
    const pendingUrl = store.consumePendingUrl(instanceId, pageId)
    const savedUrl = store.instances
      .find((i) => i.id === instanceId)
      ?.pages.find((p) => p.id === pageId)?.url
    const targetUrl = pendingUrl ?? savedUrl
    if (targetUrl) {
      await window.ipcRenderer.invoke(IPC.BROWSER_NAVIGATE, instanceId, pageId, targetUrl)
    }
  }

  // ── Webview events → relay to main (manager updates state, pushes snapshot back) ──

  wv.addEventListener('did-start-loading', () => {
    store.setPageLoading(instanceId, pageId, true)
  })

  wv.addEventListener('did-finish-load', () => {
    store.setPageLoading(instanceId, pageId, false)
    store.setPageError(instanceId, pageId, null)
    // Notify manager of settled URL/title so it can persist
    store.notifyPageState(instanceId, pageId, {
      url: wv.getURL(),
      title: wv.getTitle(),
    })
  })

  wv.addEventListener('did-fail-load', (e) => {
    const ev = e as Electron.DidFailLoadEvent
    if (ev.errorCode === -3) return // ABORTED — user navigated away
    store.setPageLoading(instanceId, pageId, false)
    store.setPageError(instanceId, pageId, ev.errorDescription || '页面加载失败')
  })

  wv.addEventListener('page-title-updated', (e) => {
    const ev = e as Electron.PageTitleUpdatedEvent
    store.notifyPageState(instanceId, pageId, { title: ev.title })
  })

  wv.addEventListener('console-message', (e) => {
    const ev = e as Electron.ConsoleMessageEvent
    window.ipcRenderer.send('debug:consoleLog', {
      level: ev.level, message: ev.message,
      sourceId: ev.sourceId, line: ev.line,
      instanceId, pageId,
    })
  })

  // ── 拦截新窗口请求 → 在当前实例创建新标签页 ──────────────────────────────
  wv.addEventListener('new-window', async (e) => {
    const ev = e as unknown as { url: string; preventDefault?: () => void }
    ev.preventDefault?.()

    const url = ev.url
    if (!url || url === 'about:blank') return

    // 非 http/https 协议（如 bytedance://、intent:// 等）直接丢弃
    try {
      const protocol = new URL(url).protocol
      if (protocol !== 'http:' && protocol !== 'https:') return
    } catch {
      return // URL 解析失败也丢弃
    }

    // 在同一实例下创建新页面并导航
    const newPageId = await window.ipcRenderer.invoke(IPC.BROWSER_CREATE_PAGE, instanceId)
    await window.ipcRenderer.invoke(IPC.BROWSER_SET_ACTIVE_PAGE, instanceId, newPageId)
    // webview 挂载后会自动注册 webContents，navigate 在 onWebviewMounted 里处理初始 URL
    // 这里通过 store 写入目标 URL，让 onWebviewMounted 的初始导航逻辑带过去
    store.setPendingUrl(instanceId, newPageId as string, url)
  })
}
</script>

<template>
  <div class="webview-container">
    <div v-if="allPages.length === 0" class="placeholder">
      <span>请在左侧选择操作</span>
    </div>

    <template v-for="p in allPages" :key="pageKey(p.instanceId, p.id)">
      <div
        class="webview-wrapper"
        :class="{ 'webview-hidden': pageKey(p.instanceId, p.id) !== activeKey }"
      >
        <div v-if="p.hasError" class="error-overlay">
          <span>{{ p.errorMessage || '页面加载失败' }}</span>
        </div>
        <webview
          :ref="(el: unknown) => onWebviewMounted(el as Element | null, p.instanceId, p.id)"
          class="webview"
          :partition="`persist:${p.instanceId}`"
          src="about:blank"
          allowpopups
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.webview-container {
  flex: 1;
  position: relative;
  overflow: hidden;
  background: #0d0d0d;
  min-height: 0;
}
.placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #444;
  font-size: 14px;
}
.webview-wrapper {
  position: absolute;
  inset: 0;
}
/* 非活跃页面：隐藏但保持渲染进程活跃（不用 display:none，避免 webContents 被挂起） */
.webview-wrapper.webview-hidden {
  visibility: hidden;
  pointer-events: none;
}
.webview {
  width: 100%;
  height: 100%;
  border: none;
  display: flex;
}
.error-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10;
  font-size: 14px;
  pointer-events: none;
  background: rgba(80, 0, 0, 0.6);
  color: #f88;
}
</style>
