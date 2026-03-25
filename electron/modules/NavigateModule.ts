import { ActionModule } from '../tasks/ActionModule'

/**
 * NavigateModule — 对当前选中实例的活跃页面导航到指定 URL。
 *
 * UI 以 target: single 调用，TaskRunner 已将 scope 限定到单个实例。
 * run() 只取 getAllInstances()[0] 操作该实例，语义与 target 一致。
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

    // target: single 时 scope 只含一个实例，取第一个即可
    const instances = this.getAllInstances()
    if (instances.length === 0) {
      this.warn('没有可用实例')
      return null
    }

    const inst = instances[0]
    try {
      const page = await inst.waitForActivePage()
      await page.navigate(url)
      this.log(`[${inst.name}] 已导航到 ${url}`, inst.instanceId)
    } catch (e) {
      this.error(`[${inst.name}] 导航失败: ${e}`, inst.instanceId)
    }

    return url
  }
}
