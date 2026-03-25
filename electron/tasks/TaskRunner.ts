import { randomUUID } from 'node:crypto'
import { GlobalContext, ExecutionScope } from './GlobalContext'
import { ModuleNotFoundError } from './errors'
import type {
  Script,
  ScriptStep,
  StepTarget,
  ExecutionResult,
  StepResult,
  InstanceStepResult,
  LogEntry,
} from './types'

/**
 * TaskRunner — 脚本执行引擎。
 *
 * 接收全局单例 GlobalContext，每次执行创建轻量 ExecutionScope，
 * 串行执行脚本步骤，多实例并发，prevResult 在步骤间传递。
 * 每次执行用 executionId 追踪，同一模块可在不同实例上并发运行。
 */
export class TaskRunner {
  onLog: ((entry: LogEntry) => void) | null = null
  onDone: ((result: ExecutionResult) => void) | null = null

  // key = executionId，支持同一模块多实例并发
  private running = new Map<string, boolean>()

  constructor(private readonly globalCtx: GlobalContext) {}

  isRunning(executionId: string): boolean {
    return this.running.get(executionId) === true
  }

  stop(executionId: string): void {
    this.running.set(executionId, false)
  }

  /** 终止所有正在运行的执行 */
  stopAll(): void {
    for (const id of this.running.keys()) {
      this.running.set(id, false)
    }
  }

  get runningCount(): number {
    let count = 0
    for (const v of this.running.values()) if (v) count++
    return count
  }

  async run(script: Script): Promise<ExecutionResult> {
    const executionId = randomUUID()
    const startTime = Date.now()
    this.running.set(executionId, true)

    const scope = new ExecutionScope(
      this.globalCtx,
      executionId,
      (entry) => this.onLog?.(entry),
      () => this.running.get(executionId) === false,
    )

    const stepResults: StepResult[] = []
    let success = true

    for (const step of script.steps) {
      if (!this.running.get(executionId)) break

      // 每步之间让出事件循环，保证 IPC 响应不被阻塞
      await new Promise<void>(r => setImmediate(r))

      const stepResult = await this._runStep(scope, step)
      stepResults.push(stepResult)

      if (!stepResult.success && !step.continueOnError) {
        success = false
        break
      }

      scope.prevResult = stepResult.result
    }

    this.running.delete(executionId)

    const result: ExecutionResult = {
      executionId,
      scriptId: script.id,
      startTime,
      endTime: Date.now(),
      success,
      stepResults,
    }

    this.onDone?.(result)
    return result
  }

  // ── Step execution ────────────────────────────────────────────────────────

  private async _runStep(scope: ExecutionScope, step: ScriptStep): Promise<StepResult> {
    const mod = this.globalCtx.getRegistry().get(step.moduleId)
    if (!mod) {
      const err = new ModuleNotFoundError(step.moduleId)
      scope.log(err.message, undefined, 'error')
      return { stepId: step.id, moduleId: step.moduleId, success: false, error: err.message }
    }

    const target = step.target ?? { type: 'global' }

    try {
      if (target.type === 'global') {
        const result = await mod.execute(scope, step.params)
        return { stepId: step.id, moduleId: step.moduleId, success: true, result }
      }

      const instances = this._resolveInstances(scope, target)
      const instanceResults = await this._runOnInstances(scope, step, instances)
      const allOk = instanceResults.every(r => r.success)

      return {
        stepId: step.id,
        moduleId: step.moduleId,
        success: allOk,
        instanceResults,
      }
    } catch (e) {
      const error = String(e)
      scope.log(error, undefined, 'error')
      return { stepId: step.id, moduleId: step.moduleId, success: false, error }
    }
  }

  private _resolveInstances(scope: ExecutionScope, target: StepTarget) {
    switch (target.type) {
      case 'all':
      case 'sequential': return scope.getAllInstances()
      case 'single':     return [scope.getInstance(target.instanceId)]
      case 'random':     return scope.randomInstances(target.count)
      case 'filter':     return scope.findInstances(inst => inst.hasTag(target.tag))
      default:           return scope.getAllInstances()
    }
  }

  private async _runOnInstances(
    scope: ExecutionScope,
    step: ScriptStep,
    instances: ReturnType<ExecutionScope['getAllInstances']>
  ): Promise<InstanceStepResult[]> {
    const mod = this.globalCtx.getRegistry().get(step.moduleId)!
    const sequential = step.target?.type === 'sequential'

    if (sequential) {
      // 串行：逐个实例执行，前一个完成后再执行下一个
      const results: InstanceStepResult[] = []
      for (const inst of instances) {
        if (!this.running.get(scope.executionId)) break
        await new Promise<void>(r => setImmediate(r))
        const instScope = new ExecutionScope(
          this.globalCtx,
          scope.executionId,
          (entry) => this.onLog?.({ ...entry, instanceId: inst.instanceId }),
          () => !this.running.get(scope.executionId),
        )
        instScope.prevResult = scope.prevResult
        try {
          const result = await mod.execute(instScope, step.params)
          results.push({ instanceId: inst.instanceId, success: true, result })
        } catch (e) {
          results.push({ instanceId: inst.instanceId, success: false, error: String(e) })
          if (!step.continueOnError) break
        }
      }
      return results
    }

    // 并发：所有实例同时执行（原有行为）
    const settled = await Promise.allSettled(
      instances.map(async (inst) => {
        const instScope = new ExecutionScope(
          this.globalCtx,
          scope.executionId,
          (entry) => this.onLog?.({ ...entry, instanceId: inst.instanceId }),
          () => !this.running.get(scope.executionId),
        )
        instScope.prevResult = scope.prevResult
        await new Promise<void>(r => setImmediate(r))
        return mod.execute(instScope, step.params)
      })
    )

    return settled.map((r, i) => ({
      instanceId: instances[i].instanceId,
      success: r.status === 'fulfilled',
      result: r.status === 'fulfilled' ? r.value : undefined,
      error: r.status === 'rejected' ? String(r.reason) : undefined,
    }))
  }
}
