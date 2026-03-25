/**
 * InstanceStore<T> — 单次执行内、单个实例的临时数据存储。
 *
 * 生命周期与 ExecutionScope 绑定，执行结束后自动销毁，无需手动清理。
 * 每个实例拥有独立的数据副本，多实例并发执行互不干扰。
 *
 * T 支持任意类型：对象、数组、基础类型、联合类型等。
 *
 * 使用示例：
 *   // 对象
 *   const s = this.getStore<{ total: number; items: string[] }>('key', () => ({ total: 0, items: [] }))
 *   s.get(instanceId).total = 18
 *   s.get(instanceId).items.push('xxx')
 *
 *   // 数组
 *   const list = this.getStore<string[]>('key', () => [])
 *   list.get(instanceId).push('item')
 *
 *   // 基础类型（用包装对象或直接 set）
 *   const counter = this.getStore<{ value: number }>('key', () => ({ value: 0 }))
 */
export class InstanceStore<T> {
  private stores = new Map<string, T>()

  constructor(private readonly defaults: () => T) {}

  /**
   * 获取指定实例的数据。
   * 首次访问时用 defaults() 初始化，后续返回同一引用。
   */
  get(instanceId: string): T {
    if (!this.stores.has(instanceId)) {
      this.stores.set(instanceId, this.defaults())
    }
    return this.stores.get(instanceId) as T
  }

  /**
   * 直接设置指定实例的数据（整体替换）。
   * 适合基础类型或需要原子替换的场景。
   */
  set(instanceId: string, value: T): void {
    this.stores.set(instanceId, value)
  }

  /** 重置指定实例的数据（恢复为初始值） */
  reset(instanceId: string): void {
    this.stores.set(instanceId, this.defaults())
  }

  /** 重置所有实例数据 */
  resetAll(): void {
    this.stores.clear()
  }

  /** 是否已有指定实例的数据 */
  has(instanceId: string): boolean {
    return this.stores.has(instanceId)
  }

  /** 获取所有实例数据的快照 */
  snapshot(): Record<string, T> {
    return Object.fromEntries(this.stores)
  }
}
