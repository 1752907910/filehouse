/**
 * doudian/types.ts — 抖店模块共享数据结构。
 *
 * 所有 doudian 子模块从此文件 import 类型和常量，
 * 避免对具体执行模块（ReadTotalCountModule）产生耦合。
 */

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
