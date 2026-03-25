import { ActionModule } from '../../tasks/ActionModule'

/** 抖店自动驳单流程共享的临时数据结构，每个实例独立一份 */
export interface DoudianRejectState {
  // ── 运行时数据 ────────────────────────────────────────────────────────────
  totalCount: number
  processedCount: number
  pendingOrderIds: string[]
  /** 按并发数分好的批次列表 */
  batches: string[][]
  /** 当前正在处理的批次索引 */
  currentBatchIndex: number
  /** 当前批次已打开的 pageId 列表 */
  openedPageIds: string[]
  // ── 业务配置（由 AutoRejectOrderModule 统一写入） ─────────────────────────
  rejectReason: string
  evidenceImages: string[]
  concurrency: number
  /** 排除的售后原因列表，命中则跳过该订单 */
  excludeReasons: string[]
  // ── 时序配置 ──────────────────────────────────────────────────────────────
  /** DOM 稳定判定窗口 (ms) */
  stableMs: number
  /** 最大等待超时 (ms) */
  timeoutMs: number
  /** 翻页后等待新内容加载 (ms) */
  pageLoadMs: number
}

export const DOUDIAN_STORE_KEY = 'doudian.autoRejectOrder'
export const doudianDefaults = (): DoudianRejectState => ({
  totalCount: -1,
  processedCount: 0,
  pendingOrderIds: [],
  batches: [],
  currentBatchIndex: 0,
  openedPageIds: [],
  rejectReason: '',
  evidenceImages: [],
  concurrency: 3,
  excludeReasons: ['与商家协商一致退款'],
  stableMs: 2000,
  timeoutMs: 30000,
  pageLoadMs: 1200,
})

/**
 * ReadTotalCountModule — 等待页面稳定后读取「共 N 条」中的总数。
 *
 * 每个实例并发独立执行，结果写入各自的 InstanceStore，
 * 供后续驳单步骤通过同一 store key 读取。
 */
export class ReadTotalCountModule extends ActionModule {
  readonly id = 'doudian.readTotalCount'
  readonly name = '读取总条数'
  readonly description = '等待页面稳定后从"共N条"中提取总数，写入实例独立存储'
  readonly group = '抖店'
  readonly buttonLabel = '🔢 读取总条数'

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

        this.log(`[${inst.name}] 等待页面稳定...`, inst.instanceId)
        await page.waitForStable(state.stableMs, state.timeoutMs)

        const total = await page.extractNumber('共', '条')

        if (total !== null) {
          state.totalCount = total
          this.log(`[${inst.name}] 总条数: ${total}`, inst.instanceId)
        } else {
          this.warn(`[${inst.name}] 未找到"共N条"元素`, inst.instanceId)
        }
      } catch (e) {
        this.error(`[${inst.name}] 执行失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }
}
