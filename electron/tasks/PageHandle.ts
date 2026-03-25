import { webContents } from 'electron'
import { CdpBridge } from './CdpBridge'
import { PageNotReadyError, TimeoutError } from './errors'
import type { RequestOptions, RequestResult } from './types'

/**
 * PageHandle — 对单个浏览器页面的操作封装。
 */
export class PageHandle {
  constructor(
    readonly pageId: string,
    readonly instanceId: string,
    private readonly wcId: number,
    public url: string,
    public title: string
  ) {}

  private getWc() {
    if (this.wcId == null) throw new PageNotReadyError(this.pageId)
    const wc = webContents.fromId(this.wcId)
    if (!wc) throw new PageNotReadyError(this.pageId)
    return wc
  }

  // ── 导航 ──────────────────────────────────────────────────────────────────
  async navigate(url: string): Promise<void> {
    this.getWc().loadURL(url)
    await new Promise<void>((resolve, reject) => {
      const wc = this.getWc()
      wc.once('did-finish-load', () => resolve())
      wc.once('did-fail-load', (_: unknown, code: number, desc: string) => {
        if (code !== -3) reject(new Error(`Navigation failed: ${desc}`))
        else resolve()
      })
      setTimeout(() => resolve(), 30000)
    })
  }

  // ── DOM 操作（Playwright）────────────────────────────────────────────────

  async waitFor(selector: string, timeout = 10000): Promise<void> {
    try {
      const page = await CdpBridge.getPage(this.wcId)
      await page.waitForSelector(selector, { timeout })
    } catch {
      throw new TimeoutError(selector, timeout)
    }
  }

  async click(selector: string): Promise<void> {
    const page = await CdpBridge.getPage(this.wcId)
    await page.click(selector)
  }

  async fill(selector: string, value: string): Promise<void> {
    const page = await CdpBridge.getPage(this.wcId)
    await page.fill(selector, value)
  }

  async getText(selector: string): Promise<string> {
    const page = await CdpBridge.getPage(this.wcId)
    return await page.textContent(selector) ?? ''
  }

  async getAttr(selector: string, attr: string): Promise<string> {
    const page = await CdpBridge.getPage(this.wcId)
    return await page.getAttribute(selector, attr) ?? ''
  }

  async exists(selector: string): Promise<boolean> {
    const page = await CdpBridge.getPage(this.wcId)
    return await page.locator(selector).count() > 0
  }

  // ── JS 执行 ───────────────────────────────────────────────────────────────
  async eval<T = unknown>(code: string): Promise<T> {
    try {
      return await (this.getWc().executeJavaScript(code) as Promise<T>)
    } catch (e) {
      if (String(e).includes('Render frame was disposed')) return undefined as T
      throw e
    }
  }

  // ── 滚动 ──────────────────────────────────────────────────────────────────

  scrollToBottom(): Promise<void> {
    return this.eval<void>(`window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })`)
  }

  scrollToTop(): Promise<void> {
    return this.eval<void>(`window.scrollTo({ top: 0, behavior: 'smooth' })`)
  }

  // ── 下拉选择器 ───────────────────────────────────────────────────────────

  /**
   * 通用下拉选择：点击触发器，等待弹出层，点击目标文本选项。
   * 兼容 Ant Design / Auxo portal 渲染。
   */
  async selectOption(triggerSelector: string, optionText: string, waitMs = 600): Promise<boolean> {
    const opened = await this.eval<boolean>(`
      (function() {
        const el = document.querySelector(${JSON.stringify(triggerSelector)});
        if (!el) return false;
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('click',     { bubbles: true, cancelable: true }));
        return true;
      })()
    `)
    if (!opened) return false

    await new Promise<void>(resolve => setTimeout(resolve, waitMs))

    return this.eval<boolean>(`
      (function() {
        const target = ${JSON.stringify(optionText)};
        const options = Array.from(document.querySelectorAll(
          '.auxo-select-item-option, .ant-select-item-option, [class*="select-item-option"]'
        ));
        const opt = options.find(el => el.textContent?.trim() === target);
        if (!opt) return false;
        opt.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()
    `)
  }

  // ── 通过文本内容点击元素 ──────────────────────────────────────────────────

  /**
   * 查找文本内容匹配的元素并触发点击。
   * 策略1：元素自身 textContent 完全匹配。
   * 策略2：元素内第一个子 span/div 文本匹配（兼容嵌套结构）。
   */
  clickByText(text: string, tags = ['a', 'button', 'div', 'span', 'li']): Promise<boolean> {
    return this.eval<boolean>(`
      (function() {
        const text = ${JSON.stringify(text)};
        const tags = ${JSON.stringify(tags)};

        for (const tag of tags) {
          const el = Array.from(document.querySelectorAll(tag))
            .find(e => e.textContent?.trim() === text);
          if (el) {
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
          }
        }

        for (const tag of tags) {
          const el = Array.from(document.querySelectorAll(tag))
            .find(e => e.querySelector('span, div')?.textContent?.trim() === text);
          if (el) {
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return true;
          }
        }

        return false;
      })()
    `)
  }

  // ── 从元素文本中提取数字 ──────────────────────────────────────────────────

  /**
   * 查找文本匹配指定前缀/后缀的元素，提取其中的整数。
   * 例如：prefix="共" suffix="条" 可从 "共18条" 中提取 18。
   *
   * 正则转义在 TS 层完成，避免在注入 JS 字符串中使用 replace 替换模式。
   */
  extractNumber(prefix: string, suffix = ''): Promise<number | null> {
    // 在 TS 层转义，生成安全的正则字符串注入到 JS 中
    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`)
    const patternJson = JSON.stringify(escapeRegex(prefix) + '(\\d+)' + escapeRegex(suffix))

    return this.eval<number | null>(`
      (function() {
        const prefix = ${JSON.stringify(prefix)};
        const suffix = ${JSON.stringify(suffix)};
        const all = Array.from(document.querySelectorAll('*'));

        // 主策略：只取直接文本节点，精确匹配前缀/后缀
        for (const el of all) {
          const text = Array.from(el.childNodes)
            .filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent ?? '')
            .join('').trim();
          if (!text.startsWith(prefix)) continue;
          if (suffix && !text.endsWith(suffix)) continue;
          const inner = text.slice(prefix.length, suffix ? text.length - suffix.length : undefined);
          const num = parseInt(inner, 10);
          if (!isNaN(num)) return num;
        }

        // 降级：全文本正则匹配（正则已在 TS 层转义）
        const pattern = new RegExp(${patternJson});
        for (const el of all) {
          const m = el.textContent?.trim().match(pattern);
          if (m) return parseInt(m[1], 10);
        }

        return null;
      })()
    `)
  }

  // ── 页面稳定等待 ──────────────────────────────────────────────────────────

  /**
   * 等待页面 DOM 稳定：stableMs 毫秒内无任何 DOM 变动视为稳定。
   */
  waitForStable(stableMs = 2000, timeoutMs = 30000): Promise<void> {
    const script = `
(function() {
  return new Promise((resolve) => {
    const STABLE_MS = ${stableMs};
    const TIMEOUT_MS = ${timeoutMs};
    let stableTimer = null;
    let observer = null;

    function done() {
      if (observer) { observer.disconnect(); observer = null; }
      if (stableTimer) { clearTimeout(stableTimer); stableTimer = null; }
      resolve();
    }

    function reset() {
      if (stableTimer) clearTimeout(stableTimer);
      stableTimer = setTimeout(done, STABLE_MS);
    }

    const timeoutId = setTimeout(done, TIMEOUT_MS);
    const origDone = done;
    done = function() { clearTimeout(timeoutId); origDone(); };

    observer = new MutationObserver(reset);
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true, characterData: false,
    });

    reset();
  });
})()`.trim()
    return this.eval<void>(script)
  }

  // ── 文件上传 ──────────────────────────────────────────────────────────────

  /**
   * 向页面上所有匹配的 input[type=file] 注入文件。
   * 使用 Playwright locator.setInputFiles，支持多文件。
   * @param selector  input 选择器，默认匹配所有隐藏的 file input
   * @param filePaths 本地文件路径数组
   */
  async setInputFiles(filePaths: string[], selector = 'input[type="file"]'): Promise<number> {
    const page = await CdpBridge.getPage(this.wcId)
    const inputs = page.locator(selector)
    const count = await inputs.count()
    if (count === 0) return 0

    for (let i = 0; i < count; i++) {
      try {
        await inputs.nth(i).setInputFiles(filePaths)
      } catch {
        // 某些 input 可能不可交互，跳过
      }
    }
    return count
  }

  /**
   * 填写页面上所有匹配的 textarea。
   * 触发 input/change 事件确保 React/Vue 响应式更新。
   */
  fillTextareas(text: string, selector = 'textarea'): Promise<number> {
    return this.eval<number>(`
      (function() {
        const areas = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype, 'value'
        )?.set;
        for (const el of areas) {
          if (nativeInputValueSetter) {
            nativeInputValueSetter.call(el, ${JSON.stringify(text)});
          } else {
            el.value = ${JSON.stringify(text)};
          }
          el.dispatchEvent(new Event('input',  { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return areas.length;
      })()
    `)
  }

  // ── 截图 ──────────────────────────────────────────────────────────────────
  async screenshot(): Promise<string> {
    const page = await CdpBridge.getPage(this.wcId)
    const buf = await page.screenshot({ type: 'png' })
    return buf.toString('base64')
  }

  // ── HTTP 接口请求（携带浏览器 cookie）────────────────────────────────────
  async request(options: RequestOptions): Promise<RequestResult> {
    const ctx = await CdpBridge.getRequestContext(this.wcId)
    const apiRequest = ctx.request

    const fetchOptions: Parameters<typeof apiRequest.fetch>[1] = {
      method: options.method,
      headers: options.headers,
    }

    if (options.body !== undefined) fetchOptions.data = options.body
    if (options.form !== undefined) fetchOptions.form = options.form

    const response = await apiRequest.fetch(options.url, fetchOptions)
    const status = response.status()
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries(response.headers())) {
      headers[k] = v
    }

    let body: unknown
    const contentType = headers['content-type'] ?? ''
    body = contentType.includes('application/json')
      ? await response.json()
      : await response.text()

    return { status, headers, body }
  }
}
