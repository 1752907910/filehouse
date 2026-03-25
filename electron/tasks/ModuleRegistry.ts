import type { TaskModule } from './types'

/**
 * ModuleRegistry — 管理所有已注册任务模块的中心仓库。
 * 重复注册时覆盖已有模块并记录警告。
 */
export class ModuleRegistry {
  private modules = new Map<string, TaskModule>()

  register(module: TaskModule): void {
    if (this.modules.has(module.id)) {
      console.warn(`[ModuleRegistry] Module '${module.id}' already registered — overwriting`)
    }
    this.modules.set(module.id, module)

    // 递归注册子模块（ActionModule.subModules）
    const subs = (module as { subModules?: TaskModule[] }).subModules
    if (subs) {
      for (const sub of subs) this.register(sub)
    }
  }

  unregister(id: string): void {
    this.modules.delete(id)
  }

  get(id: string): TaskModule | undefined {
    return this.modules.get(id)
  }

  getAll(): TaskModule[] {
    return [...this.modules.values()]
  }

  has(id: string): boolean {
    return this.modules.has(id)
  }

  /** 按 moduleType 筛选 */
  getByType(type: TaskModule['moduleType']): TaskModule[] {
    return this.getAll().filter(m => m.moduleType === type)
  }
}
