import { BaseModule } from './BaseModule'

/**
 * ActionModule — 有按钮 + 有配置，自动生成到功能区。
 *
 * 继承此类的模块会在功能区自动渲染一个可点击按钮。
 * 点击后弹出配置表单（由 params 自动渲染），确认后执行 run()。
 */
export abstract class ActionModule extends BaseModule {
  readonly moduleType = 'action' as const

  /** 按钮显示文字，默认使用 name */
  readonly buttonLabel?: string

  /** 按钮图标（emoji 或 icon key） */
  readonly buttonIcon?: string

  /** 按钮分组，同组按钮在功能区归类显示 */
  readonly group?: string

  /**
   * 声明此编排模块会依次调用的子模块 ID 列表。
   * 有此字段时，面板将渲染为"编排卡片"：顶部主按钮执行整条链，
   * 下方展开每个子模块及其独立执行按钮。
   */
  readonly calls?: string[]

  /**
   * 子模块实例列表。
   * 注册编排模块时，ModuleRegistry 会自动递归注册所有子模块。
   * calls 中的 ID 应与 subModules 中的 module.id 对应。
   */
  readonly subModules?: ActionModule[]
}
