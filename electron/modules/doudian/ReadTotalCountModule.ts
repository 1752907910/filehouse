import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './types'

// 向后兼容 re-export，已有 import 此模块的文件无需修改
export type { DoudianRejectState } from './types'
export { DOUDIAN_STORE_KEY, doudianDefaults } from './types'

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
