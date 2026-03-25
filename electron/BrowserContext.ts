import { webContents } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { PageNotReadyError } from './tasks/errors'

export interface PageSnapshot {
  id: string
  title: string
  url: string
  /** 页面是否处于挂起（节能）状态 */
  suspended: boolean
}

export interface ContextSnapshot {
  instanceId: string
  name: string
  cacheDir: string
  activePageId: string | null
  pages: PageSnapshot[]
}

interface ManagedPage {
  id: string
  title: string
  url: string
  webContentsId: number | null
  /** 是否已被挂起（setBackgroundThrottling + suspend） */
  suspended: boolean
}

/**
 * BrowserContext encapsulates one browser instance and all its pages.
 * It is the single source of truth for that instance's state.
 * All mutations go through its methods; it emits a snapshot after each change
 * so the manager can broadcast to renderer.
 */
export class BrowserContext {
  readonly instanceId: string
  name: string
  readonly cacheDir: string
  private pages = new Map<string, ManagedPage>()
  private _activePageId: string | null = null
  private pageCounter = 0

  /** Called by manager whenever state changes — used to push updates to renderer */
  onChanged: (() => void) | null = null

  constructor(instanceId: string, name: string, cacheDir: string) {
    this.instanceId = instanceId
    this.name = name
    this.cacheDir = cacheDir
    fs.mkdirSync(cacheDir, { recursive: true })
  }

  get activePageId() { return this._activePageId }

  // ── Page lifecycle ──────────────────────────────────────────────────────────

  addPage(pageId?: string): string {
    this.pageCounter++
    const id = pageId ?? randomUUID()
    this.pages.set(id, { id, title: '新页面', url: '', webContentsId: null, suspended: false })
    this._activePageId = id
    this._emit()
    return id
  }

  removePage(pageId: string): void {
    this.pages.delete(pageId)
    if (this._activePageId === pageId) {
      const ids = [...this.pages.keys()]
      this._activePageId = ids[ids.length - 1] ?? null
    }
    this._emit()
  }

  setActivePage(pageId: string): void {
    if (this.pages.has(pageId)) {
      this._activePageId = pageId
      this._emit()
    }
  }

  rename(name: string): void {
    this.name = name.trim() || this.name
    this._emit()
  }

  // ── WebContents registration ────────────────────────────────────────────────

  registerWebContents(pageId: string, wcId: number): void {
    const page = this.pages.get(pageId)
    if (page) page.webContentsId = wcId
    // No emit — this is internal plumbing, not visible state
  }

  // ── Navigation ──────────────────────────────────────────────────────────────

  navigate(pageId: string, url: string): void {
    const page = this.pages.get(pageId)
    if (!page) throw new Error(`Page ${pageId} not found in context ${this.instanceId}`)
    if (page.webContentsId == null) throw new PageNotReadyError(pageId)
    const wc = webContents.fromId(page.webContentsId)
    if (!wc) throw new PageNotReadyError(pageId)
    wc.loadURL(url)
  }

  executeJs(pageId: string, code: string): Promise<unknown> {
    const page = this.pages.get(pageId)
    if (!page?.webContentsId) throw new PageNotReadyError(pageId)
    const wc = webContents.fromId(page.webContentsId)
    if (!wc) throw new PageNotReadyError(pageId)
    return wc.executeJavaScript(code).catch(e => {
      if (String(e).includes('Render frame was disposed')) return undefined
      throw e
    })
  }

  getWebContentsId(pageId: string): number | null {
    return this.pages.get(pageId)?.webContentsId ?? null
  }

  // ── 挂起 / 恢复 ────────────────────────────────────────────────────────────

  /**
   * 挂起指定页面：降低 CPU/GPU 占用，适合长时间不使用的页面。
   * 状态写入 ManagedPage.suspended，通过 snapshot 推送到 renderer。
   */
  suspendPage(pageId: string): void {
    const page = this.pages.get(pageId)
    if (!page || page.suspended) return
    this._applyThrottle(page, true)
    page.suspended = true
    this._emit()
  }

  /**
   * 恢复指定页面：取消节流，准备执行任务。
   */
  resumePage(pageId: string): void {
    const page = this.pages.get(pageId)
    if (!page || !page.suspended) return
    this._applyThrottle(page, false)
    page.suspended = false
    this._emit()
  }

  /** 挂起此实例下所有页面 */
  suspendAll(): void {
    for (const page of this.pages.values()) {
      if (page.suspended) continue
      this._applyThrottle(page, true)
      page.suspended = true
    }
    this._emit()
  }

  /** 恢复此实例下所有页面 */
  resumeAll(): void {
    for (const page of this.pages.values()) {
      if (!page.suspended) continue
      this._applyThrottle(page, false)
      page.suspended = false
    }
    this._emit()
  }

  // ── State updates from webview events ──────────────────────────────────────

  updatePage(pageId: string, patch: Partial<Pick<ManagedPage, 'title' | 'url'>>): void {
    const page = this.pages.get(pageId)
    if (!page) return
    if (patch.title !== undefined) page.title = patch.title
    if (patch.url !== undefined) page.url = patch.url
    this._emit()
  }

  // ── Snapshot ────────────────────────────────────────────────────────────────

  snapshot(): ContextSnapshot {
    return {
      instanceId: this.instanceId,
      name: this.name,
      cacheDir: this.cacheDir,
      activePageId: this._activePageId,
      pages: [...this.pages.values()].map((p) => ({
        id: p.id,
        title: p.title,
        url: p.url,
        suspended: p.suspended,
      })),
    }
  }

  // ── Internal ────────────────────────────────────────────────────────────────

  private _applyThrottle(page: ManagedPage, throttle: boolean): void {
    if (page.webContentsId == null) return
    const wc = webContents.fromId(page.webContentsId)
    if (!wc || wc.isDestroyed()) return
    wc.setBackgroundThrottling(throttle)
    if (throttle) {
      (wc as any).suspend?.()
    } else {
      (wc as any).resume?.()
    }
  }

  private _emit(): void {
    this.onChanged?.()
  }
}
