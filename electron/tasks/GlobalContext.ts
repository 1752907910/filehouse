import { randomUUID } from 'node:crypto'
import { InstanceHandle } from './InstanceHandle'
import { InstanceNotFoundError, ModuleNotFoundError } from './errors'
import { InstanceStore } from './InstanceStore'
import type { BrowserInstanceManager } from '../browserInstanceManager'
import type { ConfigFileManager } from '../configFileManager'
import type { ModuleRegistry } from './ModuleRegistry'
import type { IExecutionScope, LogEntry } from './types'

/**
 * GlobalContext — 全局单例上下文，应用启动时创建，贯穿整个生命周期。
 *
 * 提供对所有浏览器实例和页面的完整访问能力，以及模块间调用功能。
 * 执行期间的 executionId / prevResult / logFn 由 TaskRunner 在运行时注入，
 * 不属于全局状态。
 */
export class GlobalContext {
  // 实例句柄缓存（保持标签状态）
  private handleCache = new Map<string, InstanceHandle>()
  // 配置内存缓存，避免每次 call() 都读磁盘
  private configCache: Record<string, Record<string, unknown>> | null = null

  constructor(
    private readonly manager: BrowserInstanceManager,
    private readonly registry: ModuleRegistry,
    private readonly configManager: ConfigFileManager,
  ) {
    // 启动时预加载一次
    this.configCache = this.configManager.load()
  }

  /** 当配置被保存时由外部调用，更新内存缓存使链式调用立即生效 */
  notifyConfigUpdated(data: Record<string, Record<string, unknown>>): void {
    this.configCache = data
  }

  // ── 实例访问 ──────────────────────────────────────────────────────────────

  getAllInstances(): InstanceHandle[] {
    return this.manager.getAllContexts().map(ctx => this._getHandle(ctx.instanceId))
  }

  getInstance(instanceId: string): InstanceHandle {
    if (!this.manager.hasInstance(instanceId)) {
      throw new InstanceNotFoundError(instanceId)
    }
    return this._getHandle(instanceId)
  }

  randomInstance(): InstanceHandle {
    const all = this.getAllInstances()
    if (all.length === 0) throw new InstanceNotFoundError('no instances available')
    return all[Math.floor(Math.random() * all.length)]
  }

  randomInstances(n: number): InstanceHandle[] {
    const all = this.getAllInstances()
    if (n >= all.length) return [...all]
    // Fisher-Yates shuffle, take first n
    const arr = [...all]
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return arr.slice(0, n)
  }

  findInstances(filter: (inst: InstanceHandle) => boolean): InstanceHandle[] {
    return this.getAllInstances().filter(filter)
  }

  // ── 配置读取 ──────────────────────────────────────────────────────────────

  /** 读取指定模块的已保存配置，合并模块默认值后返回（从内存缓存读，零磁盘 IO） */
  getModuleConfig(moduleId: string): Record<string, unknown> {
    const savedForModule = (this.configCache ?? {})[moduleId] ?? {}
    const mod = this.registry.get(moduleId)
    if (!mod) return savedForModule as Record<string, unknown>
    const defaults: Record<string, unknown> = {}
    for (const p of mod.params) {
      if ('default' in p && p.default !== undefined) defaults[p.key] = p.default
    }
    return { ...defaults, ...(savedForModule as Record<string, unknown>) }
  }

  // ── 模块间调用（执行期间由 ExecutionScope 代理） ──────────────────────────

  /**
   * 调用另一个模块，参数严格来自该模块的已保存配置（合并默认值）。
   * 不允许调用方传入自定义参数，保证链式调用行为与用户配置一致。
   */
  async call(
    moduleId: string,
    scope?: ExecutionScope
  ): Promise<unknown> {
    const mod = this.registry.get(moduleId)
    if (!mod) throw new ModuleNotFoundError(moduleId)
    const params = this.getModuleConfig(moduleId)
    return mod.execute(scope ?? this._bareScope(), params)
  }

  // ── 内部 ──────────────────────────────────────────────────────────────────

  private _getHandle(instanceId: string): InstanceHandle {
    let handle = this.handleCache.get(instanceId)
    if (!handle) {
      const ctx = this.manager.getContext(instanceId)
      if (!ctx) throw new InstanceNotFoundError(instanceId)
      handle = new InstanceHandle(ctx, this.manager)
      this.handleCache.set(instanceId, handle)
    }
    return handle
  }

  /** 供 TaskRunner 访问 registry（避免重复持有引用） */
  getRegistry(): ModuleRegistry {
    return this.registry
  }

  /** 创建一个无日志的裸执行作用域（用于非任务上下文的 call） */
  private _bareScope(): ExecutionScope {
    return new ExecutionScope(this, randomUUID(), () => {})
  }
}

/**
 * ExecutionScope — 单次脚本执行的轻量作用域。
 *
 * 包装 GlobalContext，附加 executionId / prevResult / logFn，
 * 供模块在执行期间使用。不持有任何长期状态。
 */
export class ExecutionScope implements IExecutionScope {
  readonly executionId: string

  /** 上一步骤的返回值，供链式调用使用 */
  prevResult: unknown = undefined

  /** 执行期间的临时 store 注册表，key = store 名称 */
  private _stores = new Map<string, InstanceStore<any>>()

  constructor(
    private readonly global: GlobalContext,
    executionId: string,
    private readonly logFn: (entry: LogEntry) => void,
    private readonly isStoppedFn: () => boolean = () => false,
  ) {
    this.executionId = executionId
  }

  // ── 代理 GlobalContext 的实例访问 ─────────────────────────────────────────

  getAllInstances() { return this.global.getAllInstances() }
  getInstance(instanceId: string) { return this.global.getInstance(instanceId) }
  randomInstance() { return this.global.randomInstance() }
  randomInstances(n: number) { return this.global.randomInstances(n) }
  findInstances(filter: (inst: InstanceHandle) => boolean) { return this.global.findInstances(filter) }

  async call(moduleId: string): Promise<unknown> {
    return this.global.call(moduleId, this)
  }

  /** 读取指定模块的已保存配置（合并默认值） */
  getModuleConfig(moduleId: string): Record<string, unknown> {
    return this.global.getModuleConfig(moduleId)
  }

  /** 检查当前执行是否已被停止 */
  isStopped(): boolean {
    return this.isStoppedFn()
  }

  // ── 实例临时数据存储 ──────────────────────────────────────────────────────

  /**
   * 获取（或创建）一个命名的 InstanceStore。
   * 同一 scope 内同名 store 始终返回同一实例，跨模块共享数据。
   *
   * @param key       store 名称，建议用模块 id（如 'doudian.autoReject'）
   * @param defaults  首次创建时的初始值工厂函数
   */
  getStore<T>(key: string, defaults: () => T): InstanceStore<T> {
    let store = this._stores.get(key)
    if (!store) {
      store = new InstanceStore<T>(defaults)
      this._stores.set(key, store)
    }
    return store as InstanceStore<T>
  }

  // ── 日志 ──────────────────────────────────────────────────────────────────

  log(message: string, instanceId?: string, level: LogEntry['level'] = 'info'): void {
    this.logFn({
      id: randomUUID(),
      executionId: this.executionId,
      time: Date.now(),
      level,
      message,
      instanceId,
    })
  }
}
