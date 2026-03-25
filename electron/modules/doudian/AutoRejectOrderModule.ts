import { ActionModule } from '../../tasks/ActionModule'
import { NavigateDoudianModule } from './NavigateDoudianModule'
import { ClickAfterSaleModule } from './ClickAfterSaleModule'
import { ClickShippedRefundModule } from './ClickShippedRefundModule'
import { ReadTotalCountModule } from './ReadTotalCountModule'
import { SetPageSizeModule } from './SetPageSizeModule'
import { CollectOrderIdsModule } from './CollectOrderIdsModule'
import { OpenRejectPagesModule } from './OpenRejectPagesModule'
import { ProcessRejectBatchModule } from './ProcessRejectBatchModule'
import { FillRejectFormModule } from './FillRejectFormModule'
import { DOUDIAN_STORE_KEY, doudianDefaults } from './types'
import type { DoudianRejectState } from './types'

/**
 * AutoRejectOrderModule — 抖店自动驳单编排。
 *
 * 子模块通过 subModules 声明，ModuleRegistry 注册此模块时会自动递归注册所有子模块。
 *
 * 链式调用顺序：
 *   1. doudian.navigate            — 导航到抖店首页
 *   2. doudian.clickAfterSale      — 点击售后工作台
 *   3. doudian.clickShippedRefund  — 点击已发货退款待处理
 *   4. doudian.readTotalCount      — 读取总条数
 *   5. doudian.setPageSize         — 滚动到底部并设置每页100条
 *   6. doudian.collectOrderIds     — 逐页采集所有售后编号
 */
export class AutoRejectOrderModule extends ActionModule {
  readonly id = 'doudian.autoRejectOrder'
  readonly name = '抖店自动驳单'
  readonly description = '自动完成抖店驳单流程'
  readonly group = '抖店'
  readonly buttonLabel = '🚫 自动驳单'

  readonly params = [
    {
      key: 'rejectReason',
      label: '驳单话术',
      type: 'textarea' as const,
      default: '',
      rows: 4,
    },
    {
      key: 'evidenceImages',
      label: '凭证图片',
      type: 'filelist' as const,
      default: [] as string[],
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] }],
    },
    {
      key: 'excludeReasons',
      label: '排除售后类型',
      type: 'list' as const,
      default: ['与商家协商一致退款'] as string[],
      placeholder: '输入售后原因，命中则跳过',
    },
    {
      key: 'concurrency',
      label: '同时处理订单数',
      type: 'number' as const,
      default: 3,
      min: 1,
      max: 20,
    },
    {
      key: 'stableMs',
      label: '页面稳定判定时间 (ms)',
      type: 'number' as const,
      default: 2000,
      min: 500,
      max: 10000,
    },
    {
      key: 'timeoutMs',
      label: '最大等待时间 (ms)',
      type: 'number' as const,
      default: 30000,
      min: 3000,
      max: 60000,
    },
    {
      key: 'pageLoadMs',
      label: '翻页后等待时间 (ms)',
      type: 'number' as const,
      default: 1200,
      min: 300,
      max: 5000,
    },
  ]
  readonly calls = [
    'doudian.navigate',
    'doudian.clickAfterSale',
    'doudian.clickShippedRefund',
    'doudian.readTotalCount',
    'doudian.setPageSize',
    'doudian.collectOrderIds',
    'doudian.openRejectPages',
    'doudian.processRejectBatch',
    'doudian.fillRejectForm',
  ]

  readonly subModules = [
    new NavigateDoudianModule(),
    new ClickAfterSaleModule(),
    new ClickShippedRefundModule(),
    new ReadTotalCountModule(),
    new SetPageSizeModule(),
    new CollectOrderIdsModule(),
    new OpenRejectPagesModule(),
    new ProcessRejectBatchModule(),
    new FillRejectFormModule(),
  ]

  async run(params: Record<string, unknown>): Promise<unknown> {
    const rejectReason = String(params.rejectReason ?? '')
    const evidenceImages = (params.evidenceImages as string[]) ?? []
    const concurrency = Number(params.concurrency ?? 3)
    const excludeReasons = (params.excludeReasons as string[]) ?? ['与商家协商一致退款']

    this.log('开始抖店自动驳单流程')

    // 将配置写入每个实例的 store，供后续驳单模块读取
    const instances = this.getAllInstances()
    for (const inst of instances) {
      const state = this.getStore<DoudianRejectState>(
        DOUDIAN_STORE_KEY, doudianDefaults
      ).get(inst.instanceId)
      state.rejectReason = rejectReason
      state.evidenceImages = evidenceImages
      state.concurrency = concurrency
      state.excludeReasons = excludeReasons
      state.stableMs = Number(params.stableMs ?? 2000)
      state.timeoutMs = Number(params.timeoutMs ?? 30000)
      state.pageLoadMs = Number(params.pageLoadMs ?? 1200)
    }

    this.log('Step 1: 导航到抖店首页...')
    await this.call('doudian.navigate')

    this.log('Step 2: 点击售后工作台...')
    await this.call('doudian.clickAfterSale')

    this.log('Step 3: 点击已发货退款待处理...')
    await this.call('doudian.clickShippedRefund')

    this.log('Step 4: 读取总条数...')
    await this.call('doudian.readTotalCount')

    this.log('Step 5: 设置每页100条...')
    await this.call('doudian.setPageSize')

    this.log('Step 6: 采集所有售后编号...')
    await this.call('doudian.collectOrderIds')

    this.log('Step 7: 按并发数分批打开驳单详情页...')
    await this.call('doudian.openRejectPages')

    this.log('Step 8: 并发执行驳单操作...')
    await this.call('doudian.processRejectBatch')

    this.log('驳单流程完成')
    return true
  }
}
