import { webContents } from 'electron'
import { chromium } from 'playwright-core'
import type { Browser, Page, BrowserContext as PwContext } from 'playwright-core'

/**
 * CdpBridge — 通过 Electron 内置 CDP 调试器连接 Playwright。
 *
 * 每个 webContents 对应一个 Playwright Page，懒初始化，按需连接。
 * 连接复用：同一 wcId 只建立一次连接。
 *
 * 匹配策略：优先用 CDP targetId 精确匹配，避免多标签页同 URL 时错乱。
 * fallback：URL 匹配 → 取第一个可用页面。
 */
export class CdpBridge {
  private static browser: Browser | null = null
  private static pageCache = new Map<number, Page>()
  // wcId → CDP targetId 缓存，避免重复调用 debugger
  private static targetIdCache = new Map<number, string>()
  private static debugPort = 9222

  /** 设置调试端口（需在 app.commandLine 中开启 --remote-debugging-port） */
  static setDebugPort(port: number): void {
    CdpBridge.debugPort = port
  }

  /** 获取或创建指定 webContents 对应的 Playwright Page */
  static async getPage(wcId: number): Promise<Page> {
    const cached = CdpBridge.pageCache.get(wcId)
    if (cached && !cached.isClosed()) return cached

    const wc = webContents.fromId(wcId)
    if (!wc) throw new Error(`WebContents ${wcId} not found`)

    // 确保浏览器连接已建立
    if (!CdpBridge.browser || !CdpBridge.browser.isConnected()) {
      CdpBridge.browser = await chromium.connectOverCDP(
        `http://localhost:${CdpBridge.debugPort}`
      )
    }

    // 获取此 webContents 的 CDP targetId（精确匹配）
    const targetId = await CdpBridge._getTargetId(wcId)

    let page: Page | null = null

    if (targetId) {
      // 精确匹配：通过 targetId 找到对应的 Playwright Page
      for (const ctx of CdpBridge.browser.contexts()) {
        for (const p of ctx.pages()) {
          try {
            // Playwright Page 内部持有 CDP session，可通过 _guid 或 evaluate 获取 targetId
            // 使用 CDP session 的 Target.getTargetInfo 验证
            const cdpSession = await p.context().newCDPSession(p)
            const info = await cdpSession.send('Target.getTargetInfo').catch(() => null)
            await cdpSession.detach().catch(() => {})
            if (info && (info as any).targetInfo?.targetId === targetId) {
              page = p
              break
            }
          } catch {
            // 某些页面可能无法建立 CDP session，跳过
          }
        }
        if (page) break
      }
    }

    // fallback 1：URL 匹配
    if (!page) {
      const targetUrl = wc.getURL()
      for (const ctx of CdpBridge.browser.contexts()) {
        for (const p of ctx.pages()) {
          if (p.url() === targetUrl) { page = p; break }
        }
        if (page) break
      }
    }

    // fallback 2：取第一个可用页面
    if (!page) {
      for (const ctx of CdpBridge.browser.contexts()) {
        const pages = ctx.pages()
        if (pages.length > 0) { page = pages[0]; break }
      }
    }

    if (!page) throw new Error(`No Playwright page found for webContents ${wcId}`)

    CdpBridge.pageCache.set(wcId, page)
    page.on('close', () => {
      CdpBridge.pageCache.delete(wcId)
      CdpBridge.targetIdCache.delete(wcId)
    })
    return page
  }

  /** 获取或创建独立的 APIRequestContext（用于接口请求，携带 cookie） */
  static async getRequestContext(wcId: number): Promise<PwContext> {
    const page = await CdpBridge.getPage(wcId)
    return page.context()
  }

  /** 清理所有缓存连接 */
  static async cleanup(): Promise<void> {
    CdpBridge.pageCache.clear()
    CdpBridge.targetIdCache.clear()
    if (CdpBridge.browser) {
      await CdpBridge.browser.close().catch(() => {})
      CdpBridge.browser = null
    }
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  /**
   * 通过 Electron debugger 获取 webContents 对应的 CDP targetId。
   * 结果缓存，避免重复调用。
   */
  private static async _getTargetId(wcId: number): Promise<string | null> {
    const cached = CdpBridge.targetIdCache.get(wcId)
    if (cached) return cached

    const wc = webContents.fromId(wcId)
    if (!wc) return null

    try {
      // 附加 debugger（已附加则忽略）
      try { wc.debugger.attach('1.3') } catch { /* already attached */ }

      const result = await wc.debugger.sendCommand('Target.getTargetInfo', {})
      const targetId: string | undefined = (result as any)?.targetInfo?.targetId
      if (targetId) {
        CdpBridge.targetIdCache.set(wcId, targetId)
        return targetId
      }
    } catch {
      // debugger 不可用时静默降级
    }
    return null
  }
}
