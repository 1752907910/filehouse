import type { PageHandle } from '../../tasks/PageHandle'
import type { InstanceHandle } from '../../tasks/InstanceHandle'
import type { DoudianRejectState } from './types'
import fs from 'node:fs'

/**
 * 抖店模块内部公共工具函数。
 * 封装页面特定的选择器和交互逻辑，供各子模块复用。
 */

const DETAIL_URL = 'https://fxg.jinritemai.com/ffa/maftersale/aftersale/detail-v3?aftersale_id='

/**
 * 打开指定批次的所有驳单详情页，并发创建标签页后导航。
 * 将打开的 pageId 列表写入 state.openedPageIds。
 *
 * @param inst        实例句柄
 * @param state       当前实例的驳单状态
 * @param batchIndex  要打开的批次索引
 * @param logFn       日志回调（由调用方模块提供）
 */
export async function openRejectBatch(
  inst: InstanceHandle,
  state: DoudianRejectState,
  batchIndex: number,
  logFn: (msg: string, instanceId?: string) => void
): Promise<void> {
  const batch = state.batches[batchIndex]
  if (!batch || batch.length === 0) return

  logFn(`[${inst.name}] 第 ${batchIndex + 1} 批，打开 ${batch.length} 个详情页...`, inst.instanceId)

  const pageIds = await Promise.all(batch.map(() => inst.createPage()))

  await Promise.all(
    pageIds.map(async (pageId, i) => {
      const page = await inst.waitForPage(pageId)
      const url = `${DETAIL_URL}${encodeURIComponent(batch[i])}`
      await page.navigate(url)
      logFn(`[${inst.name}] 已打开 ${batch[i]}`, inst.instanceId)
    })
  )

  state.openedPageIds = pageIds
  state.currentBatchIndex = batchIndex

  logFn(`[${inst.name}] 第 ${batchIndex + 1} 批 ${batch.length} 个页面已就绪`, inst.instanceId)
}

/**
 * 设置分页器每页条数。
 */
export async function setPageSize(page: PageHandle, size: number): Promise<boolean> {
  const trigger =
    '.auxo-pagination-options-size-changer .auxo-select-selector, ' +
    '.ant-pagination-options-size-changer .ant-select-selector'
  return page.selectOption(trigger, `${size} 条/页`)
}

/**
 * 通用：点击指定 CSS 选择器的下拉触发器，选择目标文本选项。
 */
export function selectDropdown(
  page: PageHandle,
  triggerSelector: string,
  optionText: string,
  waitMs = 600
): Promise<boolean> {
  return page.selectOption(triggerSelector, optionText, waitMs)
}

// ── 驳单表单填写（独立工具函数，不依赖模块实例）────────────────────────────

type LogFn = (msg: string, instanceId?: string) => void

/**
 * 填写驳单弹窗表单并提交。
 * 支持两种弹窗类型：协商表单（negotiate）和飞鸽沟通单选（radio）。
 * 两种类型都未识别时直接尝试点击提交按钮。
 */
export async function fillRejectForm(
  page: PageHandle,
  state: DoudianRejectState,
  instName: string,
  instanceId: string | undefined,
  log: LogFn,
  warn: LogFn,
  error: LogFn
): Promise<boolean> {
  const FORM_TIMEOUT = 8000
  const deadline = Date.now() + FORM_TIMEOUT

  type FormType = 'negotiate' | 'radio' | 'none'
  let formType: FormType = 'none'

  while (Date.now() < deadline) {
    formType = await page.eval<FormType>(`
      (function() {
        if (document.querySelector('label[for="form_item_NegotiateFormIDRejectReason"]')) return 'negotiate';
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

  log(`[${instName}] 弹窗类型: ${formType}`, instanceId)

  if (formType === 'none') {
    warn(`[${instName}] 未识别弹窗类型，直接尝试提交`, instanceId)
    return _clickConfirm(page, instName, instanceId, log, warn)
  }

  if (formType === 'negotiate') {
    const selected = await page.selectOption('.auxo-select-selector', '协商一致，用户取消售后', 600)
    log(`[${instName}] 选择拒绝原因: ${selected ? '成功' : '失败'}`, instanceId)
    if (!selected) return false

    await _waitForFormExpand(page, instName, instanceId, log, warn)

    if (state.evidenceImages.length > 0) {
      await _uploadImages(page, state.evidenceImages, instName, instanceId, log, warn, error)
    } else {
      log(`[${instName}] 无凭证图片，跳过上传`, instanceId)
    }

    if (state.rejectReason) {
      await _fillTextareas(page, state.rejectReason, instName, instanceId, log)
    } else {
      log(`[${instName}] 无驳单话术，跳过填写`, instanceId)
    }

    await new Promise<void>(r => setTimeout(r, 500))
    return _clickConfirm(page, instName, instanceId, log, warn)
  }

  if (formType === 'radio') {
    const btns = await page.eval<string[]>(`
      Array.from(document.querySelectorAll('button')).map(b =>
        (b.textContent?.trim() ?? '') + (b.disabled ? '[disabled]' : '') + ' cls=' + b.className.slice(0,50)
      )
    `)
    log(`[${instName}] radio弹窗按钮: ${btns.join(' | ')}`, instanceId)

    const clicked = await page.eval<boolean>(`
      (function() {
        const labels = document.querySelectorAll('.auxo-radio-wrapper');
        for (const label of labels) {
          if (label.innerText && label.innerText.includes('去飞鸽与消费者沟通解决')) {
            const input = label.querySelector('.auxo-radio-input');
            if (input) { input.click(); return true; }
          }
        }
        return false;
      })()
    `)
    log(`[${instName}] 选择"去飞鸽与消费者沟通解决": ${clicked ? '成功' : '失败'}`, instanceId)
    if (!clicked) return false

    await new Promise<void>(r => setTimeout(r, 1000))
    const autoSuccess = await page.eval<boolean>(`
      (function() {
        const msgs = Array.from(document.querySelectorAll('.auxo-message, .ant-message, [class*="message"]'));
        return msgs.some(m => (m.textContent ?? '').includes('成功') || (m.textContent ?? '').includes('已驳回'));
      })()
    `)
    if (autoSuccess) { log(`[${instName}] 选中后自动提交成功`, instanceId); return true }

    await new Promise<void>(r => setTimeout(r, 300))
    return _clickConfirm(page, instName, instanceId, log, warn)
  }

  return _clickConfirm(page, instName, instanceId, log, warn)
}

async function _waitForFormExpand(
  page: PageHandle, instName: string, instanceId: string | undefined,
  log: LogFn, warn: LogFn
): Promise<void> {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const info = await page.eval<{ textareas: number; fileInputs: number }>(`
      ({ textareas: document.querySelectorAll('textarea').length,
         fileInputs: document.querySelectorAll('input[type="file"]').length })
    `)
    log(`[${instName}] 表单展开检测: textarea=${info.textareas}, fileInput=${info.fileInputs}`, instanceId)
    if (info.textareas > 0 || info.fileInputs > 0) return
    await new Promise<void>(r => setTimeout(r, 300))
  }
  warn(`[${instName}] 等待表单展开超时`, instanceId)
}

async function _uploadImages(
  page: PageHandle, imagePaths: string[], instName: string, instanceId: string | undefined,
  log: LogFn, warn: LogFn, error: LogFn
): Promise<void> {
  const validPaths: string[] = []
  for (const p of imagePaths) {
    try { fs.accessSync(p); validPaths.push(p) }
    catch { warn(`[${instName}] 图片文件不存在: ${p}`, instanceId) }
  }
  if (validPaths.length === 0) { warn(`[${instName}] 没有有效的图片文件`, instanceId); return }

  const { webContents } = await import('electron')
  const wc = webContents.fromId((page as any).wcId)
  if (!wc) { error(`[${instName}] 无法获取 webContents`, instanceId); return }

  try { wc.debugger.attach('1.3') } catch { /* 已附加则忽略 */ }

  try {
    const doc = await wc.debugger.sendCommand('DOM.getDocument', { depth: 0 })
    const result = await wc.debugger.sendCommand('DOM.querySelectorAll', {
      nodeId: doc.root.nodeId, selector: 'input[type="file"]',
    }) as { nodeIds: number[] }
    log(`[${instName}] 找到 ${result.nodeIds.length} 个 file input`, instanceId)
    for (const nodeId of result.nodeIds) {
      try {
        await wc.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files: validPaths })
        log(`[${instName}] file input[${nodeId}] 注入 ${validPaths.length} 张图片成功`, instanceId)
      } catch (e) {
        warn(`[${instName}] file input[${nodeId}] 注入失败: ${e}`, instanceId)
      }
    }
  } catch (e) {
    error(`[${instName}] 图片上传失败: ${e}`, instanceId)
  }
}

async function _fillTextareas(
  page: PageHandle, text: string, instName: string, instanceId: string | undefined, log: LogFn
): Promise<void> {
  const count = await page.eval<number>(`
    (function() {
      const areas = Array.from(document.querySelectorAll('textarea'));
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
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
  log(`[${instName}] 已填写 ${count} 个 textarea`, instanceId)
}

async function _clickConfirm(
  page: PageHandle, instName: string, instanceId: string | undefined,
  log: LogFn, warn: LogFn
): Promise<boolean> {
  const MAX_RETRY = 3
  const WAIT_MS = 1500

  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    if (attempt === 1) {
      const btns = await page.eval<string[]>(`
        Array.from(document.querySelectorAll('button')).map(b =>
          (b.textContent?.trim() ?? '') + (b.disabled ? '[disabled]' : '') + ' cls=' + b.className.slice(0,40)
        )
      `)
      log(`[${instName}] 当前按钮列表: ${btns.join(' | ')}`, instanceId)
    }

    const clicked = await page.eval<boolean>(`
      (function() {
        const texts = ['提交', '确认', '确定'];
        for (const text of texts) {
          const btn = Array.from(document.querySelectorAll('button')).find(b =>
            b.innerText?.trim() === text && !b.disabled && b.offsetParent !== null
          );
          if (btn) { btn.click(); return true; }
        }
        return false;
      })()
    `)

    if (!clicked) {
      warn(`[${instName}] 第 ${attempt} 次未找到确认按钮`, instanceId)
      if (attempt < MAX_RETRY) { await new Promise<void>(r => setTimeout(r, 1000)); continue }
      break
    }

    log(`[${instName}] 第 ${attempt} 次点击确认，等待反馈...`, instanceId)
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

    if (success) { log(`[${instName}] 第 ${attempt} 次提交成功`, instanceId); return true }

    warn(`[${instName}] 第 ${attempt} 次未检测到成功提示${attempt < MAX_RETRY ? '，重试...' : '，放弃'}`, instanceId)
    if (attempt < MAX_RETRY) await new Promise<void>(r => setTimeout(r, 1000))
  }
  return false
}
