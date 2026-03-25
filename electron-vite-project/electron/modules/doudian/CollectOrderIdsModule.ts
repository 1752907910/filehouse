import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'
import type { PageHandle } from '../../tasks/PageHandle'

const PAGE_SIZE = 100
const MAX_RETRY = 2

/**
 * CollectOrderIdsModule — 逐页采集所有售后编号。
 * - 翻页后等待新页面加载
 * - 滚动采集过程中不等待
 * - 采集条数不足时滚回顶部重试，最多 2 次，仍不足则跳过
 */
export class CollectOrderIdsModule extends ActionModule {
  readonly id = 'doudian.collectOrderIds'
  readonly name = '采集售后编号'
  readonly description = '逐页滚动采集所有售后编号，去重后存入实例存储'
  readonly group = '抖店'
  readonly buttonLabel = '📋 采集售后编号'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {

    const instances = this.getAllInstances()
    if (instances.length === 0) {
      this.warn('没有可用实例')
      return null
    }

    await Promise.allSettled(instances.map(async (inst) => {
      const state = this.getStore<DoudianRejectState>(DOUDIAN_STORE_KEY, doudianDefaults)
        .get(inst.instanceId)

      try {
        const page = await inst.waitForActivePage()

        const total = state.totalCount
        if (total <= 0) {
          this.warn(`[${inst.name}] totalCount 未读取或为 0，跳过采集`, inst.instanceId)
          return
        }

        const totalPages = Math.ceil(total / PAGE_SIZE)
        this.log(`[${inst.name}] 总条数 ${total}，共 ${totalPages} 页，开始采集...`, inst.instanceId)

        const collected = new Set<string>()

        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          if (pageNum > 1) {
            await new Promise<void>(r => setTimeout(r, state.pageLoadMs))
          }

          // 计算本页预期条数
          const expectedOnPage = pageNum < totalPages ? PAGE_SIZE : (total % PAGE_SIZE || PAGE_SIZE)

          // 采集，不足则重试
          let pageIds: string[] = []
          for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
            pageIds = await this._collectCurrentPage(page)

            if (pageIds.length >= expectedOnPage) break

            if (attempt < MAX_RETRY) {
              this.warn(
                `[${inst.name}] 第 ${pageNum} 页采集 ${pageIds.length} 条，` +
                `预期 ${expectedOnPage} 条，第 ${attempt + 1} 次重试...`,
                inst.instanceId
              )
              await new Promise<void>(r => setTimeout(r, state.pageLoadMs))
            } else {
              this.warn(
                `[${inst.name}] 第 ${pageNum} 页重试 ${MAX_RETRY} 次后仍只采集到 ${pageIds.length} 条，跳过`,
                inst.instanceId
              )
            }
          }

          for (const id of pageIds) collected.add(id)

          this.log(
            `[${inst.name}] 第 ${pageNum}/${totalPages} 页采集 ${pageIds.length} 条` +
            `（预期 ${expectedOnPage} 条，累计 ${collected.size} 条）`,
            inst.instanceId
          )

          if (pageNum < totalPages) {
            const turned = await this._goNextPage(page)
            if (!turned) {
              this.warn(`[${inst.name}] 第 ${pageNum} 页后无法翻页，提前结束`, inst.instanceId)
              break
            }
          }
        }

        state.pendingOrderIds = [...collected]
        this.log(`[${inst.name}] 采集完成，共 ${state.pendingOrderIds.length} 条（去重后）`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 采集失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }

  /**
   * 采集当前页：滚到顶，循环瞬间滚到底，每步采集一次。
   * 滚动过程不等待，动态高度通过每次重新读 scrollHeight 处理。
   */
  private async _collectCurrentPage(page: PageHandle): Promise<string[]> {
    const ids = new Set<string>()

    await page.scrollToTop()
    for (const id of await this._scrapeIds(page)) ids.add(id)

    while (true) {
      const atBottom = await page.eval<boolean>(`
        (function() {
          window.scrollBy({ top: window.innerHeight, behavior: 'instant' });
          return (window.scrollY + window.innerHeight) >= document.body.scrollHeight - 2;
        })()
      `)

      for (const id of await this._scrapeIds(page)) ids.add(id)

      if (atBottom) break
    }

    return [...ids]
  }

  private _scrapeIds(page: PageHandle): Promise<string[]> {
    return page.eval<string[]>(`
      (function() {
        const results = [];
        const containers = Array.from(document.querySelectorAll('div'))
          .filter(el => Array.from(el.childNodes)
            .some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim() === '售后编号'));
        for (const container of containers) {
          const id = container.querySelector('span')?.textContent?.trim() ?? '';
          if (id) results.push(id);
        }
        return results;
      })()
    `)
  }

  private _goNextPage(page: PageHandle): Promise<boolean> {
    return page.eval<boolean>(`
      (function() {
        const btn = document.querySelector(
          'li.auxo-pagination-next[aria-disabled="false"], ' +
          'li.ant-pagination-next[aria-disabled="false"]'
        );
        if (!btn) return false;
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()
    `)
  }
}
