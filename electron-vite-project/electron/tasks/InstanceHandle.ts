import { PageHandle } from './PageHandle'
import { PageNotReadyError, InstanceNotFoundError } from './errors'
import type { BrowserContext } from '../BrowserContext'
import type { BrowserInstanceManager } from '../browserInstanceManager'

/**
 * InstanceHandle — 对单个浏览器实例的操作封装。
 *
 * 提供页面访问（getAllPages、getActivePage、randomPage、findPage）
 * 和标签系统（addTag、removeTag、hasTag、getTags）。
 */
export class InstanceHandle {
  private tags = new Set<string>()

  constructor(
    private readonly ctx: BrowserContext,
    private readonly manager?: BrowserInstanceManager,
  ) {}

  get instanceId(): string {
    return this.ctx.instanceId
  }

  get name(): string {
    return this.ctx.name
  }

  // ── 页面访问 ──────────────────────────────────────────────────────────────

  getAllPages(): PageHandle[] {
    return this.ctx.snapshot().pages.map(p => {
      const wcId = this.ctx.getWebContentsId(p.id)
      if (wcId == null) throw new InstanceNotFoundError(`page ${p.id} has no webContents`)
      return new PageHandle(p.id, this.instanceId, wcId, p.url, p.title)
    })
  }

  getActivePage(): PageHandle {
    const snap = this.ctx.snapshot()
    const activeId = snap.activePageId
    if (!activeId) throw new InstanceNotFoundError(`instance ${this.instanceId} has no active page`)
    const page = snap.pages.find(p => p.id === activeId)
    if (!page) throw new InstanceNotFoundError(`active page ${activeId} not found`)
    const wcId = this.ctx.getWebContentsId(activeId)
    if (wcId == null) throw new PageNotReadyError(activeId)
    return new PageHandle(activeId, this.instanceId, wcId, page.url, page.title)
  }

  /**
   * 等待活跃页面的 webContents 就绪，最多等待 timeoutMs。
   * 如果实例没有任何页面，自动创建一个新页面再等待。
   */
  async waitForActivePage(timeoutMs = 10000, pollMs = 200): Promise<PageHandle> {
    // 没有页面时自动创建
    const snap = this.ctx.snapshot()
    if (snap.pages.length === 0) {
      if (!this.manager) throw new InstanceNotFoundError(`instance ${this.instanceId} has no pages and no manager to create one`)
      const pageId = await this.createPage()
      return this.waitForPage(pageId, timeoutMs, pollMs)
    }

    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      try {
        return this.getActivePage()
      } catch (e) {
        if (!(e instanceof PageNotReadyError)) throw e
        await new Promise(r => setTimeout(r, pollMs))
      }
    }
    const current = this.ctx.snapshot()
    throw new PageNotReadyError(current.activePageId ?? this.instanceId)
  }

  randomPage(): PageHandle {
    const pages = this.getAllPages()
    if (pages.length === 0) throw new InstanceNotFoundError(`instance ${this.instanceId} has no pages`)
    return pages[Math.floor(Math.random() * pages.length)]
  }

  findPage(filter: (page: PageHandle) => boolean): PageHandle | null {
    return this.getAllPages().find(filter) ?? null
  }

  // ── 页面生命周期 ──────────────────────────────────────────────────────────

  /**
   * 在此实例下创建新页面，返回 pageId。
   * 需要 manager 注入才能使用。
   */
  async createPage(): Promise<string> {
    if (!this.manager) throw new Error('InstanceHandle: manager not injected, cannot createPage')
    return this.manager.createPage(this.instanceId)
  }

  /**
   * 关闭指定页面。
   */
  async closePage(pageId: string): Promise<void> {
    if (!this.manager) throw new Error('InstanceHandle: manager not injected, cannot closePage')
    this.manager.closePage(this.instanceId, pageId)
  }

  /**
   * 等待指定 pageId 的 webContents 就绪，返回 PageHandle。
   */
  async waitForPage(pageId: string, timeoutMs = 15000, pollMs = 200): Promise<PageHandle> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const wcId = this.ctx.getWebContentsId(pageId)
      if (wcId != null) {
        const snap = this.ctx.snapshot()
        const p = snap.pages.find(pg => pg.id === pageId)
        if (p) return new PageHandle(pageId, this.instanceId, wcId, p.url, p.title)
      }
      await new Promise(r => setTimeout(r, pollMs))
    }
    throw new PageNotReadyError(pageId)
  }

  // ── 标签系统 ──────────────────────────────────────────────────────────────

  addTag(tag: string): void {
    this.tags.add(tag)
  }

  removeTag(tag: string): void {
    this.tags.delete(tag)
  }

  hasTag(tag: string): boolean {
    return this.tags.has(tag)
  }

  getTags(): string[] {
    return [...this.tags]
  }
}
