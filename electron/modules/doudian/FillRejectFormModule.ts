import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './types'
import { fillRejectForm } from './utils'

export class FillRejectFormModule extends ActionModule {
  readonly id = 'doudian.fillRejectForm'
  readonly name = '填写驳单表单'
  readonly description = '等待驳单弹窗出现，选择拒绝原因、上传图片、填写话术并提交'
  readonly group = '抖店'
  readonly buttonLabel = '📝 填写驳单表单'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {
    const instances = this.getAllInstances()
    if (instances.length === 0) { this.warn('没有可用实例'); return null }

    await Promise.allSettled(instances.map(async (inst) => {
      const state = this.getStore<DoudianRejectState>(DOUDIAN_STORE_KEY, doudianDefaults)
        .get(inst.instanceId)

      // 单独执行时从全局配置补充业务配置（编排链执行时已由 AutoRejectOrderModule 写入）
      if (!state.rejectReason && !state.evidenceImages.length) {
        const cfg = this.getModuleConfig('doudian.autoRejectOrder')
        if (cfg.rejectReason) state.rejectReason = String(cfg.rejectReason)
        if (Array.isArray(cfg.evidenceImages)) state.evidenceImages = cfg.evidenceImages as string[]
        if (Array.isArray(cfg.excludeReasons)) state.excludeReasons = cfg.excludeReasons as string[]
        this.log(`[${inst.name}] 从配置补充：话术=${!!state.rejectReason}, 图片=${state.evidenceImages.length}张`, inst.instanceId)
      }

      try {
        const page = await inst.waitForActivePage()
        const ok = await fillRejectForm(
          page, state, inst.name, inst.instanceId,
          (msg, id) => this.log(msg, id),
          (msg, id) => this.warn(msg, id),
          (msg, id) => this.error(msg, id),
        )
        if (ok) this.log(`[${inst.name}] 驳单表单提交成功`, inst.instanceId)
        else this.warn(`[${inst.name}] 驳单表单提交失败`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 填写表单失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }
}
