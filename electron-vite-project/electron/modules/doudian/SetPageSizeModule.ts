import { ActionModule } from '../../tasks/ActionModule'
import { setPageSize } from './utils'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'

export class SetPageSizeModule extends ActionModule {
  readonly id = 'doudian.setPageSize'
  readonly name = '设置每页条数'
  readonly description = '滚动到底部，将分页器切换为100条/页'
  readonly group = '抖店'
  readonly buttonLabel = '📄 设置每页条数'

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
        await page.scrollToBottom()
        await new Promise<void>(r => setTimeout(r, 500))
        const ok = await setPageSize(page, 100)
        if (ok) this.log(`[${inst.name}] 已切换为 100 条/页`, inst.instanceId)
        else this.warn(`[${inst.name}] 未找到分页器或目标选项`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 执行失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }
}
