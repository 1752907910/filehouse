import { NavigateModule } from './NavigateModule'
import { AutoRejectOrderModule } from './doudian/AutoRejectOrderModule'
import type { TaskModule } from '../tasks/types'

/**
 * 顶层模块列表 — 只需列出独立模块和编排根模块。
 * 编排模块通过 subModules 声明子模块，ModuleRegistry 注册时自动递归注册。
 * 新增功能只需在此文件添加顶层模块实例。
 */
export const ALL_MODULES: TaskModule[] = [
  // ── 通用 ──────────────────────────────────────────────────────────────────
  new NavigateModule(),

  // ── 抖店 ──────────────────────────────────────────────────────────────────
  new AutoRejectOrderModule(),
]
