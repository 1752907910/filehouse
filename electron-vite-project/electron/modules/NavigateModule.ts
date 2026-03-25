import { ActionModule } from '../tasks/ActionModule'

/**
 * NavigateModule — 对当前实例的活跃页面导航到指定 URL。
 * target 设为 'all' 时对所有实例并发执行。
 */
export class NavigateModule extends ActionModule {
  readonly id = 'navigate'
  readonly name = '页面导航'
  readonly description = '导航到指定 URL'
  readonly group = '浏览器'
  readonly buttonLabel = '🌐 导航'

  readonly params = [
    {
      key: 'url',
      label: '目标 URL',
      type: 'string' as const,
      default: 'http://fxg.jinritemai.com/login/common',
      required: true,
      placeholder: 'https://...',
    },
  ]

  async run(params: Record<string, unknown>): Promise<unknown> {
    const url = String(params.url ?? '')
    if (!url) {
      this.warn('未提供 URL，跳过导航')
      return null
    }

    // ctx 由 TaskRunner 注入，this.ctx 是 ExecutionScope
    // 当 target=all 时，TaskRunner 已为每个实例创建独立 scope
    // 这里直接取当前 scope 下的第一个实例（或全部）
    const instances = this.getAllInstances()
    if (instances.length === 0) {
      this.warn('没有可用实例')
      return null
    }

    for (const inst of instances) {
      try {
        const page = await inst.waitForActivePage()
        await page.navigate(url)
        this.log(`[${inst.name}] 已导航到 ${url}`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 导航失败: ${e}`, inst.instanceId)
      }
    }

    return url
  }
}
