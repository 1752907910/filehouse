import type { PageHandle } from '../../tasks/PageHandle'

/**
 * 抖店模块内部公共工具函数。
 * 封装页面特定的选择器和交互逻辑，供各子模块复用。
 */

/**
 * 设置分页器每页条数。
 * 触发器：`.auxo-pagination-options-size-changer .auxo-select-selector`
 *
 * @param page      PageHandle 实例
 * @param size      目标条数，如 100
 * @returns         true = 成功，false = 未找到
 */
export async function setPageSize(page: PageHandle, size: number): Promise<boolean> {
  const trigger =
    '.auxo-pagination-options-size-changer .auxo-select-selector, ' +
    '.ant-pagination-options-size-changer .ant-select-selector'
  return page.selectOption(trigger, `${size} 条/页`)
}

/**
 * 通用：点击指定 CSS 选择器的下拉触发器，选择目标文本选项。
 * 当业务需要操作非分页器的其他下拉时直接调用此函数。
 *
 * @param page             PageHandle 实例
 * @param triggerSelector  触发器 CSS 选择器
 * @param optionText       目标选项文本（完全匹配）
 * @param waitMs           等待弹出层渲染时间，默认 600ms
 */
export function selectDropdown(
  page: PageHandle,
  triggerSelector: string,
  optionText: string,
  waitMs = 600
): Promise<boolean> {
  return page.selectOption(triggerSelector, optionText, waitMs)
}
