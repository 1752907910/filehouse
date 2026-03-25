import { BaseModule } from './BaseModule'

/**
 * ConfigModule — 有配置，无按钮，纯数据。
 *
 * 适合：全局参数配置、账号信息、目标URL列表等。
 * 其他模块通过 ctx.call('configModuleId', {}) 读取配置值。
 * run() 直接返回当前 params，无需额外实现。
 */
export abstract class ConfigModule extends BaseModule {
  readonly moduleType = 'config' as const

  async run(params: Record<string, unknown>): Promise<unknown> {
    return params
  }
}
