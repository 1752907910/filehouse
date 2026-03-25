import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'
import type { PageHandle } from '../../tasks/PageHandle'

const MAX_CLICK_RETRY = 2
const VERIFY_WAIT_MS = 800 // 点击后等待页面响应

export class ClickShippedRefundModule extends ActionModule {
  readonly id = 'doudian.clickShippedRefund'
  readonly name = '点击已发货退款待处理'
  readonly description = '等待售后列表页稳定后点击已发货退款待处理，并验证选中状态'
  readonly group = '抖店'
  readonly buttonLabel = '📦 已发货退款待处理'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {
    const instances = this.getAllInstances()
    if (instances.length === 0) { this.warn('没有可用实例'); return null }

    await Promise.allSettled(instances.map(async (inst) => {
      const state = this.getStore<DoudianRejectState>(DOUDIAN_STORE_KEY, doudianDefaults)
        .get(inst.instanceId)
      try {
        const page = await inst.waitForActivePage()
        this.log(`[${inst.name}] 等待售后页面加载...`, inst.instanceId)

        // 等待页面跳转到售后工作台（URL 包含 aftersale）
        const deadline = Date.now() + state.timeoutMs
        while (Date.now() < deadline) {
          const url = await page.eval<string>(`location.href`)
          if (url.includes('aftersale') || url.includes('after_sale')) break
          await new Promise<void>(r => setTimeout(r, 300))
        }

        this.log(`[${inst.name}] 等待页面稳定...`, inst.instanceId)
        await page.waitForStable(state.stableMs, state.timeoutMs)

        let selected = false
        for (let attempt = 0; attempt <= MAX_CLICK_RETRY; attempt++) {
          // 先检查是否已经选中（避免重复点击）
          selected = await this._isSelected(page)
          if (selected) {
            this.log(`[${inst.name}] 已发货退款待处理已选中`, inst.instanceId)
            break
          }

          // 点击
          const clicked = await page.clickByText('已发货退款待处理')
          if (!clicked) {
            this.error(`[${inst.name}] 未找到"已发货退款待处理"元素`, inst.instanceId)
            break
          }

          // 等待页面响应后验证
          await new Promise<void>(r => setTimeout(r, VERIFY_WAIT_MS))
          selected = await this._isSelected(page)

          if (selected) {
            this.log(`[${inst.name}] 点击成功，已选中（第 ${attempt + 1} 次）`, inst.instanceId)
            break
          }

          if (attempt < MAX_CLICK_RETRY) {
            this.warn(
              `[${inst.name}] 点击后未检测到选中状态，第 ${attempt + 1} 次重试...`,
              inst.instanceId
            )
          } else {
            this.error(
              `[${inst.name}] 重试 ${MAX_CLICK_RETRY} 次后仍未选中，继续执行`,
              inst.instanceId
            )
          }
        }
      } catch (e) {
        this.error(`[${inst.name}] 执行失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }

  /**
   * 检查"已发货退款待处理"筛选项是否已选中。
   * 选中状态的元素带有 styles_itemSelected__WsCT6 class。
   */
  private _isSelected(page: PageHandle): Promise<boolean> {
    return page.eval<boolean>(`
      (function() {
        const items = Array.from(document.querySelectorAll('[class*="styles_item__"]'));
        return items.some(el =>
          el.textContent?.includes('已发货退款待处理') &&
          el.className.includes('styles_itemSelected__')
        );
      })()
    `)
  }
}
