import { defineStore } from 'pinia'
import { IPC } from '../types/ipc'
import type { BrowserInstanceState, BrowserPageState } from '../types/browser'

const TARGET_URL = 'http://fxg.jinritemai.com/login/common'

interface ContextSnapshot {
  instanceId: string
  name: string
  cacheDir: string
  activePageId: string | null
  pages: { id: string; title: string; url: string; suspended: boolean }[]
}

interface ManagerSnapshot {
  activeInstanceId: string | null
  contexts: ContextSnapshot[]
}

/**
 * Renderer-side mirror of BrowserInstanceManager state.
 *
 * All mutations are commands sent to main process.
 * State is updated exclusively via 'context:stateChanged' push events from main.
 * This store does NOT own any business logic.
 */
export const useBrowserInstanceStore = defineStore('browserInstance', {
  state: () => ({
    instances: [] as BrowserInstanceState[],
    activeInstanceId: null as string | null,
    _listenerAttached: false,
    // 新窗口拦截时暂存目标 URL，key = `instanceId::pageId`
    _pendingUrls: {} as Record<string, string>,
  }),

  getters: {
    activeInstance(state): BrowserInstanceState | null {
      return state.instances.find((i) => i.id === state.activeInstanceId) ?? null
    },
    activePages(): BrowserPageState[] {
      return this.activeInstance?.pages ?? []
    },
    activePageId(): string | null {
      return this.activeInstance?.activePageId ?? null
    },
  },

  actions: {
    // ── Bootstrap ─────────────────────────────────────────────────────────────

    /**
     * Called once at app startup.
     * Attaches the state-change listener and loads persisted contexts.
     * If none exist, creates a fresh instance.
     */
    async init(): Promise<void> {
      if (!this._listenerAttached) {
        this._listenerAttached = true
        window.ipcRenderer.on(IPC.CONTEXT_STATE_CHANGED, (_e: unknown, ...args: unknown[]) => {
          this._applySnapshot(args[0] as ManagerSnapshot)
        })
      }

      const snap = await window.ipcRenderer.invoke(IPC.CONTEXT_LOAD) as ManagerSnapshot | null
      if (snap && snap.contexts.length > 0) {
        this._applySnapshot(snap)
      } else {
        await this.createInstance()
      }
    },

    // ── Commands → main process ───────────────────────────────────────────────

    async createInstance(): Promise<void> {
      // Main will push stateChanged after creating; we just wait for the result
      // to know the new pageId for initial navigation
      const result = await window.ipcRenderer.invoke(IPC.BROWSER_CREATE_INSTANCE) as {
        instanceId: string; pageId: string
      }
      // Navigate to target URL — this is a UI-level decision, not manager's job
      await window.ipcRenderer.invoke(IPC.BROWSER_NAVIGATE, result.instanceId, result.pageId, TARGET_URL)
    },

    async closeInstance(instanceId: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_CLOSE_INSTANCE, instanceId)
    },

    async renameInstance(instanceId: string, name: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_RENAME_INSTANCE, instanceId, name)
    },

    async setActiveInstance(instanceId: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_SET_ACTIVE_INSTANCE, instanceId)
    },

    async createPage(instanceId: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_CREATE_PAGE, instanceId)
    },

    async closePage(instanceId: string, pageId: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_CLOSE_PAGE, instanceId, pageId)
    },

    async setActivePage(instanceId: string, pageId: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_SET_ACTIVE_PAGE, instanceId, pageId)
    },

    async navigate(instanceId: string, pageId: string, url: string): Promise<void> {
      await window.ipcRenderer.invoke(IPC.BROWSER_NAVIGATE, instanceId, pageId, url)
    },

    // ── Webview event relay → main (fire-and-forget) ──────────────────────────

    notifyPageState(instanceId: string, pageId: string, patch: { title?: string; url?: string }): void {
      window.ipcRenderer.send(IPC.BROWSER_UPDATE_PAGE_STATE, instanceId, pageId, patch)
    },

    // ── Snapshot application ──────────────────────────────────────────────────

    _applySnapshot(snap: ManagerSnapshot): void {
      this.activeInstanceId = snap.activeInstanceId
      this.instances = snap.contexts.map((ctx) => ({
        id: ctx.instanceId,
        name: ctx.name,
        cacheDir: ctx.cacheDir,
        activePageId: ctx.activePageId,
        pages: ctx.pages.map((p) => ({
          id: p.id,
          title: p.title,
          url: p.url,
          suspended: p.suspended,
          isLoading: false,
          hasError: false,
        })),
      }))
    },

    // ── 新窗口拦截：暂存待导航 URL ───────────────────────────────────────────

    setPendingUrl(instanceId: string, pageId: string, url: string): void {
      this._pendingUrls[`${instanceId}::${pageId}`] = url
    },

    /** 消费一次 pendingUrl，消费后删除，返回 url 或 null */
    consumePendingUrl(instanceId: string, pageId: string): string | null {
      const key = `${instanceId}::${pageId}`
      const url = this._pendingUrls[key] ?? null
      if (url) delete this._pendingUrls[key]
      return url
    },

    // ── Local-only UI state (loading/error overlays) ──────────────────────────

    setPageLoading(instanceId: string, pageId: string, loading: boolean): void {
      const page = this.instances.find((i) => i.id === instanceId)?.pages.find((p) => p.id === pageId)
      if (page) page.isLoading = loading
    },

    setPageError(instanceId: string, pageId: string, error: string | null): void {
      const page = this.instances.find((i) => i.id === instanceId)?.pages.find((p) => p.id === pageId)
      if (page) { page.hasError = error !== null; page.errorMessage = error ?? undefined }
    },
  },
})
