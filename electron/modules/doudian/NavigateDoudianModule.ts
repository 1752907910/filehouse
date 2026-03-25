import { ActionModule } from '../../tasks/ActionModule'

/**
 * NavigateDoudianModule — 导航到抖店商家后台首页。
 */
export class NavigateDoudianModule extends ActionModule {
  readonly id = 'doudian.navigate'
  readonly name = '导航到抖店首页'
  readonly description = '导航到抖店商家后台首页'
  readonly group = '抖店'
  readonly buttonLabel = '🏠 抖店首页'

  readonly params = []

  async run(_params: Record<string, unknown>): Promise<unknown> {
    const url = 'https://fxg.jinritemai.com/ffa/mshop/homepage/index'
    const instances = this.getAllInstances()

    if (instances.length === 0) {
      this.warn('没有可用实例')
      return null
    }

    for (const inst of instances) {
      try {
        const page = await inst.waitForActivePage()
        await page.navigate(url)
        this.log(`[${inst.name}] 已导航到抖店首页`, inst.instanceId)
      } catch (e) {
        this.error(`[${inst.name}] 导航失败: ${e}`, inst.instanceId)
      }
    }

    return url
  }
}
