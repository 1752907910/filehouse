import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'

const DETAIL_URL = 'https://fxg.jinritemai.com/ffa/maftersale/aftersale/detail-v3?aftersale_id='

/**
 * OpenRejectPagesModule — 按并发数分批打开驳单详情页。
 *
 * 逻辑：
 *   1. 从 store 读取 pendingOrderIds 和 concurrency
 *   2. 将订单列表按 concurrency 分组（ceil(total / concurrency) 批）
 *   3. 每批并发打开对应数量的新标签页，导航到详情页
 *   4. 将已打开的 pageId 列表写回 store（供后续驳单模块使用）
 *
 * 例：33 条 / concurrency=10 → 第1批10条、第2批10条、第3批10条、第4批3条
 * 每批处理完后关闭这批页面，再开下一批。
 * 本模块只负责"打开"，实际驳单操作由后续模块完成。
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

      // 将分批信息写入 store，供后续驳单模块逐批读取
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

      // 打开第一批页面
      await this._openBatch(inst, state, 0)
    }))

    return true
  }

  /**
   * 打开指定批次的所有详情页，并发创建标签页后导航。
   * 将打开的 pageId 列表写入 state.openedPageIds。
   */
  async _openBatch(
    inst: import('../../tasks/InstanceHandle').InstanceHandle,
    state: DoudianRejectState & { batches: string[][]; currentBatchIndex: number; openedPageIds: string[] },
    batchIndex: number
  ): Promise<void> {
    const batch = state.batches[batchIndex]
    if (!batch || batch.length === 0) return

    this.log(
      `[${inst.name}] 第 ${batchIndex + 1} 批，打开 ${batch.length} 个详情页...`,
      inst.instanceId
    )

    // 并发创建页面
    const pageIds = await Promise.all(
      batch.map(() => inst.createPage())
    )

    // 等待所有页面就绪后并发导航
    await Promise.all(
      pageIds.map(async (pageId, i) => {
        const page = await inst.waitForPage(pageId)
        const url = `${DETAIL_URL}${encodeURIComponent(batch[i])}`
        await page.navigate(url)
        this.log(`[${inst.name}] 已打开 ${batch[i]}`, inst.instanceId)
      })
    )

    state.openedPageIds = pageIds
    state.currentBatchIndex = batchIndex

    this.log(
      `[${inst.name}] 第 ${batchIndex + 1} 批 ${batch.length} 个页面已就绪`,
      inst.instanceId
    )
  }
}
