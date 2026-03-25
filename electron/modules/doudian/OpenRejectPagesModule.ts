import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './types'
import { openRejectBatch } from './utils'

/**
 * OpenRejectPagesModule — 按并发数分批打开驳单详情页。
 */
export class OpenRejectPagesModule extends ActionModule {
  readonly id = 'doudian.openRejectPages'
  readonly name = '批量打开驳单页'
  readonly description = '按并发数分批打开售后详情页，准备驳单操作'
  readonly group = '抖店'
  readonly buttonLabel = '📂 打开驳单页'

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

      const ids = state.pendingOrderIds
      if (ids.length === 0) {
        this.warn(`[${inst.name}] 没有待驳单编号，跳过`, inst.instanceId)
        return
      }

      const concurrency = state.concurrency
      const totalBatches = Math.ceil(ids.length / concurrency)

      this.log(
        `[${inst.name}] 共 ${ids.length} 条，并发 ${concurrency}，分 ${totalBatches} 批处理`,
        inst.instanceId
      )

      state.batches = []
      for (let i = 0; i < ids.length; i += concurrency) {
        state.batches.push(ids.slice(i, i + concurrency))
      }
      state.currentBatchIndex = 0
      state.openedPageIds = []

      this.log(
        `[${inst.name}] 分批计划已写入 store，准备开始第 1 批（${state.batches[0].length} 条）`,
        inst.instanceId
      )

      await openRejectBatch(inst, state, 0, (msg, id) => this.log(msg, id))
    }))

    return true
  }
}
