import { BaseModule } from './BaseModule'

/**
 * ServiceModule — 无按钮，后台长线运行。
 *
 * 适合：监听页面变化、定时轮询、保持登录状态等持续性任务。
 * 通过 isRunning 标志位优雅退出，子类在 start() 中用 while(this.isRunning) 循环。
 */
export abstract class ServiceModule extends BaseModule {
  readonly moduleType = 'service' as const

  private _running = false

  get isRunning(): boolean {
    return this._running
  }

  /** 启动服务，子类实现具体逻辑 */
  abstract start(params: Record<string, unknown>): Promise<void>

  /** 停止服务，设置标志位让 start() 中的循环退出 */
  stop(): void {
    this._running = false
  }

  async run(params: Record<string, unknown>): Promise<unknown> {
    this._running = true
    try {
      await this.start(params)
    } finally {
      this._running = false
    }
    return null
  }
}
