// Feature: task-automation-engine, Property 4: 并发执行结果完整性
// Feature: task-automation-engine, Property 7: continueOnError 隔离性
// Feature: task-automation-engine, Property 8: 执行日志 executionId 一致性
import { describe, it, expect, vi } from 'vitest'
import * as fc from 'fast-check'
import { TaskRunner } from './TaskRunner'
import { GlobalContext } from './GlobalContext'
import { ModuleRegistry } from './ModuleRegistry'
import { ActionModule } from './ActionModule'
import type { Script, LogEntry } from './types'

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeMockManager(instanceIds: string[]) {
  return {
    getAllContexts: () => instanceIds.map(id => ({ instanceId: id, name: id })),
    getContext: (id: string) => instanceIds.includes(id) ? { instanceId: id, name: id } : undefined,
    hasInstance: (id: string) => instanceIds.includes(id),
  } as any
}

function makeRunner(instanceIds: string[], registry: ModuleRegistry) {
  const manager = makeMockManager(instanceIds)
  const mockConfig = { load: () => null, save: () => {} } as any
  const globalCtx = new GlobalContext(manager, registry, mockConfig)
  return new TaskRunner(globalCtx)
}

function makeOkModule(id: string, result: unknown = 'ok') {
  class OkMod extends ActionModule {
    readonly id = id
    readonly name = id
    async run() { return result }
  }
  return new OkMod()
}

function makeFailModule(id: string) {
  class FailMod extends ActionModule {
    readonly id = id
    readonly name = id
    async run(): Promise<unknown> { throw new Error('fail:' + id) }
  }
  return new FailMod()
}

function makeScript(steps: Script['steps']): Script {
  return { id: 'script-1', name: 'test', steps, createdAt: 0, updatedAt: 0 }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('TaskRunner', () => {
  it('Property 4: target=all 时 instanceResults 长度等于实例数', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.uuid(), { minLength: 1, maxLength: 8 }),
        async (instanceIds) => {
          const unique = [...new Set(instanceIds)]
          const registry = new ModuleRegistry()
          registry.register(makeOkModule('mod1'))
          const runner = makeRunner(unique, registry)
          const script = makeScript([{ id: 's1', moduleId: 'mod1', params: {}, target: { type: 'all' } }])
          const result = await runner.run(script)
          expect(result.stepResults[0].instanceResults?.length).toBe(unique.length)
        }
      ),
      { numRuns: 100 }
    )
  })

  it('Property 7: continueOnError=true 时后续步骤仍执行', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 5 }),
        async (extraSteps) => {
          const registry = new ModuleRegistry()
          registry.register(makeFailModule('fail'))
          const executed: string[] = []
          class TrackMod extends ActionModule {
            readonly id = 'track'
            readonly name = 'track'
            async run() { executed.push('track'); return null }
          }
          registry.register(new TrackMod())
          const runner = makeRunner([], registry)
          const steps: Script['steps'] = [
            { id: 'f1', moduleId: 'fail', params: {}, continueOnError: true },
            ...Array.from({ length: extraSteps }, (_, i) => ({ id: `t${i}`, moduleId: 'track', params: {} })),
          ]
          executed.length = 0
          await runner.run(makeScript(steps))
          expect(executed.length).toBe(extraSteps)
        }
      ),
      { numRuns: 100 }
    )
  })

  it('continueOnError=false 时后续步骤不执行', async () => {
    const registry = new ModuleRegistry()
    registry.register(makeFailModule('fail'))
    let ran = false
    class AfterMod extends ActionModule {
      readonly id = 'after'
      readonly name = 'after'
      async run() { ran = true; return null }
    }
    registry.register(new AfterMod())
    const runner = makeRunner([], registry)
    const script = makeScript([
      { id: 's1', moduleId: 'fail', params: {}, continueOnError: false },
      { id: 's2', moduleId: 'after', params: {} },
    ])
    await runner.run(script)
    expect(ran).toBe(false)
  })

  it('Property 8: 所有 LogEntry 的 executionId 相同', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.uuid(), { minLength: 1, maxLength: 5 }),
        async (instanceIds) => {
          const unique = [...new Set(instanceIds)]
          const registry = new ModuleRegistry()
          class LogMod extends ActionModule {
            readonly id = 'logmod'
            readonly name = 'logmod'
            async run() { this.log('hello'); return null }
          }
          registry.register(new LogMod())
          const logs: LogEntry[] = []
          const runner = makeRunner(unique, registry)
          runner.onLog = (e) => logs.push(e)
          const script = makeScript([{ id: 's1', moduleId: 'logmod', params: {}, target: { type: 'all' } }])
          const result = await runner.run(script)
          for (const log of logs) {
            expect(log.executionId).toBe(result.executionId)
          }
        }
      ),
      { numRuns: 100 }
    )
  })

  it('onDone is called with final result', async () => {
    const registry = new ModuleRegistry()
    registry.register(makeOkModule('mod1', 42))
    const runner = makeRunner([], registry)
    const done = vi.fn()
    runner.onDone = done
    const script = makeScript([{ id: 's1', moduleId: 'mod1', params: {} }])
    const result = await runner.run(script)
    expect(done).toHaveBeenCalledOnce()
    expect(done).toHaveBeenCalledWith(result)
  })
})
