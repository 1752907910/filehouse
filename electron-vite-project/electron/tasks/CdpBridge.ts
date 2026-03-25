import { webContents } from 'electron'
import { chromium } from 'playwright-core'
import type { Browser, Page, BrowserContext as PwContext } from 'playwright-core'

/**
 * CdpBridge — 通过 Electron 内置 CDP 调试器连接 Playwright。
 *
 * 每个 webContents 对应一个 Playwright Page，懒初始化，按需连接。
 * 连接复用：同一 wcId 只建立一次连接。
 */
export class CdpBridge {
  private static browser: Browser | null = null
  private static pageCache = new Map<number, Page>()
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

    // 找到对应的 Playwright Page（通过 URL 或 title 匹配）
    const targetUrl = wc.getURL()
    let page: Page | null = null

    for (const ctx of CdpBridge.browser.contexts()) {
      for (const p of ctx.pages()) {
        if (p.url() === targetUrl) {
          page = p
          break
        }
      }
      if (page) break
    }

    // 如果没找到匹配页面，取第一个可用页面（fallback）
    if (!page) {
      const allPages: Page[] = []
      for (const ctx of CdpBridge.browser.contexts()) {
        allPages.push(...ctx.pages())
      }
      page = allPages[0] ?? null
    }

    if (!page) throw new Error(`No Playwright page found for webContents ${wcId}`)

    CdpBridge.pageCache.set(wcId, page)
    page.on('close', () => CdpBridge.pageCache.delete(wcId))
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
    if (CdpBridge.browser) {
      await CdpBridge.browser.close().catch(() => {})
      CdpBridge.browser = null
    }
  }
}
