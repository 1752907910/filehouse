import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { BrowserContext } from './BrowserContext'
import type { ContextSnapshot } from './BrowserContext'
import { ContextPersistenceManager } from './contextPersistenceManager'
import { InstanceNotFoundError } from './tasks/errors'

export interface ManagerSnapshot {
  activeInstanceId: string | null
  contexts: ContextSnapshot[]
}

/**
 * BrowserInstanceManager is the single authority over all browser contexts.
 *
 * Responsibilities:
 *  - Create / destroy BrowserContext objects
 *  - Persist state via ContextPersistenceManager
 *  - Push state snapshots to renderer via the onSnapshot callback
 *
 * The renderer store is a read-only mirror; all mutations flow through here.
 */
export class BrowserInstanceManager {
  private contexts = new Map<string, BrowserContext>()
  private _activeInstanceId: string | null = null
  private instanceCounter = 0
  private readonly appRoot: string
  private readonly persistence: ContextPersistenceManager

  /** Set by main.ts — called whenever state changes to push to renderer */
  onSnapshot: ((snap: ManagerSnapshot) => void) | null = null

  constructor(appRoot: string) {
    this.appRoot = appRoot
    this.persistence = new ContextPersistenceManager(appRoot)
  }

  // ── Startup ─────────────────────────────────────────────────────────────────

  /**
   * Load persisted contexts from disk.
   * Returns the initial snapshot so renderer can hydrate its store.
   */
  loadPersistedContexts(): ManagerSnapshot | null {
    const data = this.persistence.load()
    if (!data || data.instances.length === 0) return null

    for (const inst of data.instances) {
      const ctx = new BrowserContext(inst.instanceId, inst.name, inst.cacheDir)
      for (const p of inst.pages) {
        ctx.addPage(p.id)
        ctx.updatePage(p.id, { title: p.title, url: p.url })
      }
      if (inst.activePageId) ctx.setActivePage(inst.activePageId)
      ctx.onChanged = () => this._onContextChanged()
      this.contexts.set(inst.instanceId, ctx)
      this.instanceCounter++
    }
    this._activeInstanceId = data.activeInstanceId ?? [...this.contexts.keys()][0] ?? null
    return this._snapshot()
  }

  // ── Instance lifecycle ───────────────────────────────────────────────────────

  createInstance(): { instanceId: string; name: string; cacheDir: string; pageId: string } {
    this.instanceCounter++
    const instanceId = randomUUID()
    const name = `实例 ${this.instanceCounter}`
    const cacheDir = path.join(this.appRoot, 'cache', instanceId)

    const ctx = new BrowserContext(instanceId, name, cacheDir)
    const pageId = ctx.addPage()
    ctx.onChanged = () => this._onContextChanged()
    this.contexts.set(instanceId, ctx)
    this._activeInstanceId = instanceId

    this._persist()
    this._emit()
    return { instanceId, name, cacheDir, pageId }
  }

  closeInstance(instanceId: string): void {
    this.contexts.delete(instanceId)
    if (this._activeInstanceId === instanceId) {
      this._activeInstanceId = [...this.contexts.keys()].pop() ?? null
    }
    this._persist()
    this._emit()
  }

  renameInstance(instanceId: string, name: string): void {
    this.contexts.get(instanceId)?.rename(name)
    // onChanged will call _onContextChanged → persist + emit
  }

  setActiveInstance(instanceId: string): void {
    if (this.contexts.has(instanceId)) {
      this._activeInstanceId = instanceId
      this._persist()
      this._emit()
    }
  }

  // ── Page lifecycle ───────────────────────────────────────────────────────────

  createPage(instanceId: string): string {
    const ctx = this._require(instanceId)
    const pageId = ctx.addPage()
    // onChanged handles persist + emit
    return pageId
  }

  closePage(instanceId: string, pageId: string): void {
    this._require(instanceId).removePage(pageId)
  }

  setActivePage(instanceId: string, pageId: string): void {
    this._require(instanceId).setActivePage(pageId)
  }

  // ── WebContents / navigation ─────────────────────────────────────────────────

  registerWebContents(instanceId: string, pageId: string, wcId: number): void {
    this._require(instanceId).registerWebContents(pageId, wcId)
  }

  navigate(instanceId: string, pageId: string, url: string): void {
    this._require(instanceId).navigate(pageId, url)
  }

  executeJs(instanceId: string, pageId: string, code: string): Promise<unknown> {
    return this._require(instanceId).executeJs(pageId, code)
  }

  getWebContentsId(instanceId: string, pageId: string): number | null {
    return this.contexts.get(instanceId)?.getWebContentsId(pageId) ?? null
  }

  // ── Page state updates (from webview events via renderer) ────────────────────

  updatePageState(instanceId: string, pageId: string, patch: { title?: string; url?: string }): void {
    this.contexts.get(instanceId)?.updatePage(pageId, patch)
    // onChanged handles persist + emit
  }

  // ── Queries ──────────────────────────────────────────────────────────────────

  hasInstance(instanceId: string): boolean {
    return this.contexts.has(instanceId)
  }

  getSnapshot(): ManagerSnapshot {
    return this._snapshot()
  }

  /** 返回所有 BrowserContext 实例（供 GlobalContext 使用） */
  getAllContexts(): import('./BrowserContext').BrowserContext[] {
    return [...this.contexts.values()]
  }

  /** 返回指定 BrowserContext（供 GlobalContext 使用） */
  getContext(instanceId: string): import('./BrowserContext').BrowserContext | undefined {
    return this.contexts.get(instanceId)
  }

  /** 退出前立即写盘（绕过防抖） */
  flush(): Promise<void> {
    return this.persistence.flush()
  }

  /** 恢复所有实例下所有页面（任务执行前调用） */
  resumeAll(): void {
    for (const ctx of this.contexts.values()) ctx.resumeAll()
  }

  /** 挂起所有实例下所有页面（长时间无任务时调用） */
  suspendAll(): void {
    for (const ctx of this.contexts.values()) ctx.suspendAll()
  }

  // ── Internal ─────────────────────────────────────────────────────────────────

  private _require(instanceId: string): BrowserContext {
    const ctx = this.contexts.get(instanceId)
    if (!ctx) throw new InstanceNotFoundError(instanceId)
    return ctx
  }

  private _emitTimer: ReturnType<typeof setTimeout> | null = null

  private _onContextChanged(): void {
    this._persist()
    // 节流：16ms 内多次变化只 emit 一次，避免高频 title/url 更新阻塞主进程
    if (!this._emitTimer) {
      this._emitTimer = setTimeout(() => {
        this._emitTimer = null
        this._emit()
      }, 16)
    }
  }

  private _snapshot(): ManagerSnapshot {
    return {
      activeInstanceId: this._activeInstanceId,
      contexts: [...this.contexts.values()].map((c) => c.snapshot()),
    }
  }

  private _persist(): void {
    this.persistence.save({
      activeInstanceId: this._activeInstanceId,
      instances: [...this.contexts.values()].map((c) => c.snapshot()),
    })
  }

  private _emit(): void {
    this.onSnapshot?.(this._snapshot())
  }
}
