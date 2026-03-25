import { ActionModule } from '../../tasks/ActionModule'
import { DOUDIAN_STORE_KEY, doudianDefaults, type DoudianRejectState } from './ReadTotalCountModule'
import type { PageHandle } from '../../tasks/PageHandle'
import fs from 'node:fs'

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
        const cfg = (this.ctx as any).getModuleConfig('doudian.autoRejectOrder') as Record<string, unknown>
        if (cfg.rejectReason) state.rejectReason = String(cfg.rejectReason)
        if (Array.isArray(cfg.evidenceImages)) state.evidenceImages = cfg.evidenceImages as string[]
        if (Array.isArray(cfg.excludeReasons)) state.excludeReasons = cfg.excludeReasons as string[]
        this.log(`[${inst.name}] 从配置补充：话术=${!!state.rejectReason}, 图片=${state.evidenceImages.length}张`, inst.instanceId)
      }

      try {
        const page = await inst.waitForActivePage()
        const ok = await this.fillForm(page, state, inst.name, inst.instanceId)
        if (ok) this.log(`[${inst.name}] 驳单表单提交成功`, inst.instanceId)
        else this.warn(`[${inst.name}] 驳单表单提交失败`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 填写表单失败: ${e}`, inst.instanceId)
      }
    }))

    return true
  }

  async fillForm(
    page: PageHandle,
    state: DoudianRejectState,
    instName: string,
    instanceId?: string
  ): Promise<boolean> {
    const FORM_TIMEOUT = 8000
    const deadline = Date.now() + FORM_TIMEOUT

    // 1. 等待弹窗内容出现，判断是哪种表单类型
    type FormType = 'negotiate' | 'radio' | 'none'
    let formType: FormType = 'none'

    while (Date.now() < deadline) {
      formType = await page.eval<FormType>(`
        (function() {
          // 类型1：协商表单
          if (document.querySelector('label[for="form_item_NegotiateFormIDRejectReason"]')) return 'negotiate';
          // 类型2：飞鸽沟通 radio（用 innerText 匹配，避免遮罩层干扰）
          const labels = document.querySelectorAll('.auxo-radio-wrapper');
          for (const label of labels) {
            if (label.innerText && label.innerText.includes('去飞鸽与消费者沟通解决')) return 'radio';
          }
          return 'none';
        })()
      `)
      if (formType !== 'none') break
      await new Promise<void>(r => setTimeout(r, 300))
    }

    this.log(`[${instName}] 弹窗类型: ${formType}`, instanceId)

    // ── 两种类型都没找到，直接尝试点提交 ────────────────────────────────────
    if (formType === 'none') {
      this.warn(`[${instName}] 未识别弹窗类型，直接尝试提交`, instanceId)
      return this._clickConfirm(page, instName, instanceId)
    }
    if (formType === 'negotiate') {
      const selected = await page.selectOption('.auxo-select-selector', '协商一致，用户取消售后', 600)
      this.log(`[${instName}] 选择拒绝原因: ${selected ? '成功' : '失败'}`, instanceId)
      if (!selected) return false

      await this._waitForFormExpand(page, instName, instanceId)

      if (state.evidenceImages.length > 0) {
        await this._uploadImages(page, state.evidenceImages, instName, instanceId)
      } else {
        this.log(`[${instName}] 无凭证图片，跳过上传`, instanceId)
      }

      if (state.rejectReason) {
        await this._fillTextareas(page, state.rejectReason, instName, instanceId)
      } else {
        this.log(`[${instName}] 无驳单话术，跳过填写`, instanceId)
      }

      await new Promise<void>(r => setTimeout(r, 500))
      return this._clickConfirm(page, instName, instanceId)
    }

    // ── 类型2：飞鸽沟通单选（选中"去飞鸽与消费者沟通解决"后提交）──────────
    if (formType === 'radio') {
      // 先 log 弹窗里的按钮，帮助调试
      const btns = await page.eval<string[]>(`
        Array.from(document.querySelectorAll('button')).map(b =>
          (b.textContent?.trim() ?? '') + (b.disabled ? '[disabled]' : '') + ' cls=' + b.className.slice(0,50)
        )
      `)
      this.log(`[${instName}] radio弹窗按钮: ${btns.join(' | ')}`, instanceId)
      const clicked = await page.eval<boolean>(`
        (function() {
          const labels = document.querySelectorAll('.auxo-radio-wrapper');
          for (const label of labels) {
            if (label.innerText && label.innerText.includes('去飞鸽与消费者沟通解决')) {
              const input = label.querySelector('.auxo-radio-input');
              if (input) {
                input.click();
                return true;
              }
            }
          }
          return false;
        })()
      `)
      this.log(`[${instName}] 选择"去飞鸽与消费者沟通解决": ${clicked ? '成功' : '失败'}`, instanceId)
      if (!clicked) return false

      // 等待一下，检查是否自动提交成功
      await new Promise<void>(r => setTimeout(r, 1000))
      const autoSuccess = await page.eval<boolean>(`
        (function() {
          const msgs = Array.from(document.querySelectorAll('.auxo-message, .ant-message, [class*="message"]'));
          return msgs.some(m => (m.textContent ?? '').includes('成功') || (m.textContent ?? '').includes('已驳回'));
        })()
      `)
      if (autoSuccess) {
        this.log(`[${instName}] 选中后自动提交成功`, instanceId)
        return true
      }

      // 没有自动提交，找确认按钮
      await new Promise<void>(r => setTimeout(r, 300))
      return this._clickConfirm(page, instName, instanceId)
    }

    // 兜底
    return this._clickConfirm(page, instName, instanceId)
  }

  private async _waitForFormExpand(page: PageHandle, instName: string, instanceId?: string): Promise<void> {
    const deadline = Date.now() + 5000
    while (Date.now() < deadline) {
      const info = await page.eval<{ textareas: number; fileInputs: number }>(`
        ({
          textareas: document.querySelectorAll('textarea').length,
          fileInputs: document.querySelectorAll('input[type="file"]').length
        })
      `)
      this.log(`[${instName}] 表单展开检测: textarea=${info.textareas}, fileInput=${info.fileInputs}`, instanceId)
      if (info.textareas > 0 || info.fileInputs > 0) return
      await new Promise<void>(r => setTimeout(r, 300))
    }
    this.warn(`[${instName}] 等待表单展开超时`, instanceId)
  }

  /** 用 webContents.debugger 注入文件到所有 file input，不依赖 CDP 外部端口 */
  private async _uploadImages(
    page: PageHandle,
    imagePaths: string[],
    instName: string,
    instanceId?: string
  ): Promise<void> {
    const validPaths: string[] = []
    for (const p of imagePaths) {
      try { fs.accessSync(p); validPaths.push(p) }
      catch { this.warn(`[${instName}] 图片文件不存在: ${p}`, instanceId) }
    }
    if (validPaths.length === 0) { this.warn(`[${instName}] 没有有效的图片文件`, instanceId); return }

    const { webContents } = await import('electron')
    const wc = webContents.fromId((page as any).wcId)
    if (!wc) { this.error(`[${instName}] 无法获取 webContents`, instanceId); return }

    try { wc.debugger.attach('1.3') } catch { /* 已附加则忽略 */ }

    try {
      const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: 0 })
      const result = await wc.debugger.sendCommand('DOM.querySelectorAll', {
        nodeId: doc.root.nodeId,
        selector: 'input[type="file"]',
      }) as { nodeIds: number[] }
      this.log(`[${instName}] 找到 ${result.nodeIds.length} 个 file input`, instanceId)
      for (const nodeId of result.nodeIds) {
        try {
          await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: validPaths })
          this.log(`[${instName}] file input[${nodeId}] 注入 ${validPaths.length} 张图片成功`, instanceId)
        } catch (e) {
          this.warn(`[${instName}] file input[${nodeId}] 注入失败: ${e}`, instanceId)
        }
      }
    } catch (e) {
      this.error(`[${instName}] 图片上传失败: ${e}`, instanceId)
    }
  }

  /** 用 React nativeInputValueSetter 绕过受控组件保护填写所有 textarea */
  private async _fillTextareas(
    page: PageHandle,
    text: string,
    instName: string,
    instanceId?: string
  ): Promise<void> {
    const count = await page.eval<number>(`
      (function() {
        const areas = Array.from(document.querySelectorAll('textarea'));
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLTextAreaElement.prototype, 'value'
        )?.set;
        let filled = 0;
        for (const el of areas) {
          try {
            if (setter) setter.call(el, ${JSON.stringify(text)});
            else el.value = ${JSON.stringify(text)};
            el.dispatchEvent(new Event('input',  { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            filled++;
          } catch {}
        }
        return filled;
      })()
    `)
    this.log(`[${instName}] 已填写 ${count} 个 textarea`, instanceId)
  }

  private async _clickConfirm(page: PageHandle, instName: string, instanceId?: string): Promise<boolean> {
    const MAX_RETRY = 3
    const WAIT_MS = 1500

    for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
      // 先 log 当前页面所有可见按钮，帮助调试
      if (attempt === 1) {
        const btns = await page.eval<string[]>(`
          Array.from(document.querySelectorAll('button')).map(b =>
            (b.textContent?.trim() ?? '') + (b.disabled ? '[disabled]' : '') + ' cls=' + b.className.slice(0,40)
          )
        `)
        this.log(`[${instName}] 当前按钮列表: ${btns.join(' | ')}`, instanceId)
      }

      const clicked = await page.eval<boolean>(`
        (function() {
          // 用 innerText + offsetParent 确保只点可见按钮
          const texts = ['提交', '确认', '确定'];
          for (const text of texts) {
            const btns = Array.from(document.querySelectorAll('button'));
            const btn = btns.find(b =>
              b.innerText?.trim() === text &&
              !b.disabled &&
              b.offsetParent !== null
            );
            if (btn) {
              btn.click();
              return true;
            }
          }
          return false;
        })()
      `)

      if (!clicked) {
        this.warn(`[${instName}] 第 ${attempt} 次未找到确认按钮`, instanceId)
        if (attempt < MAX_RETRY) {
          await new Promise<void>(r => setTimeout(r, 1000))
          continue
        }
        break
      }

      this.log(`[${instName}] 第 ${attempt} 次点击确认，等待反馈...`, instanceId)
      await new Promise<void>(r => setTimeout(r, WAIT_MS))

      const success = await page.eval<boolean>(`
        (function() {
          const msgs = Array.from(document.querySelectorAll('.auxo-message, .ant-message, [class*="message"]'));
          for (const msg of msgs) {
            const text = msg.textContent ?? '';
            if (text.includes('成功') || text.includes('已驳回') || text.includes('操作成功')) return true;
          }
          return false;
        })()
      `)

      if (success) {
        this.log(`[${instName}] 第 ${attempt} 次提交成功`, instanceId)
        return true
      }

      this.warn(`[${instName}] 第 ${attempt} 次未检测到成功提示${attempt < MAX_RETRY ? '，重试...' : '，放弃'}`, instanceId)
      if (attempt < MAX_RETRY) await new Promise<void>(r => setTimeout(r, 1000))
    }

    return false
  }
}
