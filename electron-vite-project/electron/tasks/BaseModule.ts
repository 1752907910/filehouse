import fs from 'node:fs/promises'
import path from 'node:path'
import type { ModuleParam, TaskModule } from './types'
import type { ExecutionScope } from './GlobalContext'
import type { InstanceHandle } from './InstanceHandle'

/**
 * BaseModule — 所有任务模块的基类。
 *
 * 子类继承后通过 this.xxx 直接访问所有能力：
 *   - 实例访问：getAllInstances、randomInstance、forAllInstances 等
 *   - 日志：log、warn、error
 *   - 模块间调用：call
 *   - Node.js：this.fs、this.path
 *   - 工具：sleep
 */
export abstract class BaseModule implements TaskModule {
  abstract readonly id: string
  abstract readonly name: string
  readonly description?: string
  readonly params: ModuleParam[] = []
  abstract readonly moduleType: 'action' | 'service' | 'config'

  // 由 execute() 在调用前注入，子类通过 this 访问
  protected ctx!: ExecutionScope

  // ── Node.js 能力 ──────────────────────────────────────────────────────────
  protected readonly fs = fs
  protected readonly path = path

  // ── 实例访问快捷方法 ──────────────────────────────────────────────────────
  protected getAllInstances(): InstanceHandle[] {
    return this.ctx.getAllInstances()
  }

  protected getInstance(instanceId: string): InstanceHandle {
    return this.ctx.getInstance(instanceId)
  }

  protected randomInstance(): InstanceHandle {
    return this.ctx.randomInstance()
  }

  protected randomInstances(n: number): InstanceHandle[] {
    return this.ctx.randomInstances(n)
  }

  protected findInstances(filter: (inst: InstanceHandle) => boolean): InstanceHandle[] {
    return this.ctx.findInstances(filter)
  }

  // ── 实例临时数据存储 ──────────────────────────────────────────────────────
  /**
   * 获取当前执行 scope 内的命名 InstanceStore。
   * 同一 scope 内同名 store 跨模块共享，适合在编排链中传递中间数据。
   *
   * @param key      store 名称，建议用编排模块 id（如 'doudian.autoReject'）
   * @param defaults 首次创建时的初始值工厂
   */
  protected getStore<T>(key: string, defaults: () => T) {
    return this.ctx.getStore(key, defaults)
  }

  // ── 模块间调用 ────────────────────────────────────────────────────────────
  /**
   * 调用另一个模块，参数严格来自该模块的已保存配置。
   * 不允许传入自定义参数，保证链式调用行为与用户配置一致。
   */
  protected call(moduleId: string): Promise<unknown> {
    return this.ctx.call(moduleId)
  }

  // ── 日志 ──────────────────────────────────────────────────────────────────
  protected log(message: string, instanceId?: string): void {
    this.ctx.log(message, instanceId, 'info')
  }

  protected warn(message: string, instanceId?: string): void {
    this.ctx.log(message, instanceId, 'warn')
  }

  protected error(message: string, instanceId?: string): void {
    this.ctx.log(message, instanceId, 'error')
  }

  // ── 工具方法 ──────────────────────────────────────────────────────────────
  protected sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  /** 对所有实例并发执行，单个失败不影响其他 */
  protected async forAllInstances<T>(
    fn: (inst: InstanceHandle) => Promise<T>
  ): Promise<{ instanceId: string; result?: T; error?: string }[]> {
    const instances = this.getAllInstances()
    const results = await Promise.allSettled(instances.map(fn))
    return results.map((r, i) => ({
      instanceId: instances[i].instanceId,
      result: r.status === 'fulfilled' ? r.value : undefined,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
    }))
  }

  /** 对随机 N 个实例并发执行 */
  protected async forRandomInstances<T>(
    n: number,
    fn: (inst: InstanceHandle) => Promise<T>
  ): Promise<{ instanceId: string; result?: T; error?: string }[]> {
    const instances = this.randomInstances(n)
    const results = await Promise.allSettled(instances.map(fn))
    return results.map((r, i) => ({
      instanceId: instances[i].instanceId,
      result: r.status === 'fulfilled' ? r.value : undefined,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
    }))
  }

  // ── 停止检查 ──────────────────────────────────────────────────────────────
  /** 检查当前执行是否已被停止（stopAll 后返回 true） */
  protected isStopped(): boolean {
    return this.ctx.isStopped()
  }

  /** 读取指定模块的已保存配置（合并默认值），用于子模块单独执行时补充配置 */
  protected getModuleConfig(moduleId: string): Record<string, unknown> {
    return this.ctx.getModuleConfig(moduleId)
  }

  // ── 子类必须实现 ──────────────────────────────────────────────────────────
  abstract run(params: Record<string, unknown>): Promise<unknown>

  /** TaskRunner 调用此方法：注入 ctx 后调用 run() */
  async execute(ctx: ExecutionScope, params: Record<string, unknown>): Promise<unknown> {
    this.ctx = ctx
    return this.run(params)
  }
}
