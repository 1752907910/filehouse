import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'

export class ClickAfterSaleModule extends ActionModule {
  readonly id = 'doudian.clickAfterSale'
  readonly name = '点击售后工作台'
  readonly description = '等待页面稳定后点击售后工作台入口'
  readonly group = '抖店'
  readonly buttonLabel = '🔧 售后工作台'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {
    const instances = this.getAllInstances()
    if (instances.length === 0) { this.warn('没有可用实例'); return null }

    await Promise.allSettled(instances.map(async (inst) => {
      const state = this.getStore<DoudianRejectState>(DOUDIAN_STORE_KEY, doudianDefaults)
        .get(inst.instanceId)
      try {
        const page = await inst.waitForActivePage()
        this.log(`[${inst.name}] 等待页面稳定...`, inst.instanceId)
        await page.waitForStable(state.stableMs, state.timeoutMs)
        const clicked = await page.clickByText('售后工作台')
        if (clicked) this.log(`[${inst.name}] 已点击售后工作台`, inst.instanceId)
        else this.error(`[${inst.name}] 未找到售后工作台元素`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 执行失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }
}
