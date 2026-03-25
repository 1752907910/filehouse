import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'
import { FillRejectFormModule } from './FillRejectFormModule'
import type { PageHandle } from '../../tasks/PageHandle'
import type { InstanceHandle } from '../../tasks/InstanceHandle'

const DETAIL_URL = 'https://fxg.jinritemai.com/ffa/maftersale/aftersale/detail-v3?aftersale_id='
const PAGE_LOAD_TIMEOUT = 20000
const POLL_MS = 300

export class ProcessRejectBatchModule extends ActionModule {
  readonly id = 'doudian.processRejectBatch'
  readonly name = '批量驳单处理'
  readonly description = '对已打开的详情页并发执行驳单操作，每页独立处理'
  readonly group = '抖店'
  readonly buttonLabel = '⚡ 批量驳单'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {
    const instances = this.getAllInstances()
    if (instances.length === 0) { this.warn('没有可用实例'); return null }

    await Promise.allSettled(instances.map(inst => this._processInstance(inst)))
    return true
  }
  private async _processInstance(inst: InstanceHandle): Promise<void> {
    const state = this.getStore<DoudianRejectState>(DOUDIAN_STORE_KEY, doudianDefaults)
      .get(inst.instanceId)

    if (state.batches.length === 0) {
      this.warn(`[${inst.name}] 没有分批数据，跳过`, inst.instanceId)
      return
    }

    const totalBatches = state.batches.length
    this.log(`[${inst.name}] 开始处理 ${totalBatches} 批，共 ${state.pendingOrderIds.length} 条`, inst.instanceId)

    for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
      // ── 全局停止检查 ──────────────────────────────────────────────────────
      if (this.isStopped()) {
        this.warn(`[${inst.name}] 任务已停止，中断驳单`, inst.instanceId)
        break
      }

      const batch = state.batches[batchIdx]
      const pageIds = state.openedPageIds

      if (batchIdx > 0) {
        await this._openBatch(inst, state, batchIdx)
      }

      this.log(
        `[${inst.name}] 第 ${batchIdx + 1}/${totalBatches} 批，并发处理 ${batch.length} 个订单...`,
        inst.instanceId
      )

      const results = await Promise.allSettled(
        pageIds.map((pageId, i) => this._processOnePage(inst, pageId, batch[i], state))
      )

      let ok = 0, fail = 0
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) ok++
        else fail++
      }

      this.log(
        `[${inst.name}] 第 ${batchIdx + 1} 批完成：成功 ${ok}，失败/跳过 ${fail}`,
        inst.instanceId
      )

      state.processedCount += ok

      await Promise.allSettled(pageIds.map(pid => inst.closePage(pid)))
      state.openedPageIds = []
    }

    this.log(`[${inst.name}] 全部处理完成，共驳单 ${state.processedCount} 条`, inst.instanceId)
  }

  private async _processOnePage(
    inst: InstanceHandle,
    pageId: string,
    orderId: string,
    state: DoudianRejectState
  ): Promise<boolean> {
    // 每页处理前也检查停止
    if (this.isStopped()) return false

    try {
      const page = await inst.waitForPage(pageId, PAGE_LOAD_TIMEOUT)
      await this._waitForPageLoad(page, state.timeoutMs)

      // 检查售后原因是否在排除列表
      if (state.excludeReasons.length > 0) {
        const reason = await this._getAfterSaleReason(page)
        if (reason && state.excludeReasons.some(r => reason.includes(r))) {
          this.log(`[${inst.name}] 订单 ${orderId} 售后原因"${reason}"在排除列表，跳过`, inst.instanceId)
          return false
        }
      }

      // 检查并点击"拒绝退款"
      const canReject = await this._checkRejectButton(page)
      if (!canReject) {
        this.warn(`[${inst.name}] 订单 ${orderId} 无可用"拒绝退款"按钮，跳过`, inst.instanceId)
        return false
      }

      const clicked = await this._clickRejectButton(page)
      if (!clicked) {
        this.warn(`[${inst.name}] 订单 ${orderId} 点击"拒绝退款"失败`, inst.instanceId)
        return false
      }

      this.log(`[${inst.name}] 订单 ${orderId} 已点击拒绝退款`, inst.instanceId)

      // 委托 FillRejectFormModule 填写表单
      // 每次创建新实例并注入当前 ctx，避免并发时 ctx 被覆盖
      const filler = new FillRejectFormModule()
      filler['ctx'] = this.ctx
      const submitted = await filler.fillForm(page, state, inst.name, inst.instanceId)
      if (!submitted) {
        this.warn(`[${inst.name}] 订单 ${orderId} 填写驳单表单失败`, inst.instanceId)
        return false
      }

      this.log(`[${inst.name}] 订单 ${orderId} 驳单提交成功`, inst.instanceId)
      return true
    } catch (e) {
      this.error(`[${inst.name}] 订单 ${orderId} 处理失败: ${e}`, inst.instanceId)
      return false
    }
  }

  private async _waitForPageLoad(page: PageHandle, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const ready = await page.eval<boolean>(`
        (function() {
          return document.querySelector('[data-guide="refund_audit_refuse_new"]') !== null
              || document.querySelector('[data-guide="reject_sign_refund"]') !== null
              || document.querySelector('[class*="operationBtn"]') !== null
        })()
      `)
      if (ready) return
      await new Promise<void>(r => setTimeout(r, POLL_MS))
    }
  }

  private _getAfterSaleReason(page: PageHandle): Promise<string | null> {
    return page.eval<string | null>(`
      (function() {
        const labels = Array.from(document.querySelectorAll('[class*="label-"]'));
        for (const label of labels) {
          if (label.textContent?.trim() === '售后原因') {
            const content = label.nextElementSibling
              ?? label.parentElement?.querySelector('[class*="content-"]');
            if (content) return content.textContent?.trim() ?? null;
          }
        }
        return null;
      })()
    `)
  }

  private _checkRejectButton(page: PageHandle): Promise<boolean> {
    return page.eval<boolean>(`
      (function() {
        const btn = document.querySelector('button[data-guide="refund_audit_refuse_new"]');
        if (!btn || btn.disabled) return false;
        if (btn.style.pointerEvents === 'none') return false;
        if (btn.closest('[class*="tooltip-disabled"]')) return false;
        return true;
      })()
    `)
  }

  private _clickRejectButton(page: PageHandle): Promise<boolean> {
    return page.eval<boolean>(`
      (function() {
        const btn = document.querySelector('button[data-guide="refund_audit_refuse_new"]');
        if (!btn || btn.disabled) return false;
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()
    `)
  }

  private async _openBatch(
    inst: InstanceHandle,
    state: DoudianRejectState,
    batchIdx: number
  ): Promise<void> {
    const batch = state.batches[batchIdx]
    const pageIds = await Promise.all(batch.map(() => inst.createPage()))
    await Promise.all(
      pageIds.map(async (pageId, i) => {
        const page = await inst.waitForPage(pageId)
        await page.navigate(`${DETAIL_URL}${encodeURIComponent(batch[i])}`)
      })
    )
    state.openedPageIds = pageIds
    state.currentBatchIndex = batchIdx
  }
}
