import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { GlobalContext, ExecutionScope } from './GlobalContext'
import { ModuleNotFoundError, InstanceNotFoundError } from './errors'
import type { BrowserInstanceManager } from '../browserInstanceManager'
import type { ModuleRegistry } from './ModuleRegistry'
import type { BrowserContext } from '../BrowserContext'

// ── Test doubles ──────────────────────────────────────────────────────────────

function makeCtx(instanceId: string): BrowserContext {
  return {
    instanceId,
    name: `Instance ${instanceId}`,
    snapshot: () => ({ instanceId, name: `Instance ${instanceId}`, cacheDir: '', activePageId: null, pages: [] }),
    getWebContentsId: () => null,
  } as unknown as BrowserContext
}

function makeManager(instanceIds: string[]): BrowserInstanceManager {
  const ctxMap = new Map(instanceIds.map(id => [id, makeCtx(id)]))
  return {
    getAllContexts: () => [...ctxMap.values()],
    getContext: (id: string) => ctxMap.get(id),
    hasInstance: (id: string) => ctxMap.has(id),
  } as unknown as BrowserInstanceManager
}

function makeRegistry(modules: { id: string }[] = []): ModuleRegistry {
  const map = new Map(modules.map(m => [m.id, m]))
  return {
    get: (id: string) => map.get(id),
    has: (id: string) => map.has(id),
  } as unknown as ModuleRegistry
}

function makeGlobalCtx(instanceIds: string[], modules: { id: string }[] = []) {
  const mockConfig = { load: () => null, save: () => {} } as any
  return new GlobalContext(makeManager(instanceIds), makeRegistry(modules), mockConfig)
}

function makeScope(instanceIds: string[], modules: { id: string }[] = []) {
  const logs: unknown[] = []
  const global = makeGlobalCtx(instanceIds, modules)
  const scope = new ExecutionScope(global, 'exec-1', (e) => logs.push(e))
  return { global, scope, logs }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GlobalContext', () => {
  it('getAllInstances returns all instances', () => {
    const ctx = makeGlobalCtx(['a', 'b', 'c'])
    expect(ctx.getAllInstances()).toHaveLength(3)
  })

  it('getInstance returns correct handle', () => {
    const ctx = makeGlobalCtx(['a', 'b'])
    expect(ctx.getInstance('a').instanceId).toBe('a')
  })

  it('getInstance throws for unknown id', () => {
    const ctx = makeGlobalCtx(['a'])
    expect(() => ctx.getInstance('z')).toThrow(InstanceNotFoundError)
  })

  it('call throws ModuleNotFoundError for unknown module', async () => {
    const ctx = makeGlobalCtx([])
    await expect(ctx.call('nonexistent')).rejects.toThrow(ModuleNotFoundError)
  })

  // Feature: task-automation-engine, Property 2: GlobalContext 实例完整性
  it('Property 2: getAllInstances length equals manager instance count', () => {
    fc.assert(fc.property(
      fc.uniqueArray(fc.uuid(), { minLength: 0, maxLength: 20 }),
      (ids) => {
        const ctx = makeGlobalCtx(ids)
        expect(ctx.getAllInstances()).toHaveLength(ids.length)
      }
    ), { numRuns: 100 })
  })

  // Feature: task-automation-engine, Property 3: randomInstances 不重复性
  it('Property 3: randomInstances returns no duplicate instanceIds', () => {
    fc.assert(fc.property(
      fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 20 }),
      fc.integer({ min: 1, max: 20 }),
      (ids, n) => {
        const ctx = makeGlobalCtx(ids)
        const count = Math.min(n, ids.length)
        const result = ctx.randomInstances(count)
        const resultIds = result.map(h => h.instanceId)
        const unique = new Set(resultIds)
        expect(unique.size).toBe(resultIds.length)
        expect(result.length).toBe(count)
        resultIds.forEach(id => expect(ids).toContain(id))
      }
    ), { numRuns: 100 })
  })

  it('randomInstances returns all when n >= total', () => {
    const ctx = makeGlobalCtx(['a', 'b', 'c'])
    expect(ctx.randomInstances(10)).toHaveLength(3)
  })

  it('findInstances filters correctly', () => {
    const ctx = makeGlobalCtx(['a', 'b', 'c'])
    const result = ctx.findInstances(h => h.instanceId !== 'b')
    expect(result).toHaveLength(2)
    expect(result.map(h => h.instanceId)).not.toContain('b')
  })
})

describe('ExecutionScope', () => {
  it('log calls logFn with correct fields', () => {
    const { scope, logs } = makeScope([])
    scope.log('hello', 'inst1', 'warn')
    expect(logs[0]).toMatchObject({
      executionId: 'exec-1',
      message: 'hello',
      instanceId: 'inst1',
      level: 'warn',
    })
  })

  it('all log entries share the same executionId', () => {
    const { scope, logs } = makeScope([])
    scope.log('a')
    scope.log('b')
    scope.log('c')
    const ids = new Set((logs as any[]).map(e => e.executionId))
    expect(ids.size).toBe(1)
  })

  it('proxies getAllInstances from GlobalContext', () => {
    const { scope } = makeScope(['x', 'y'])
    expect(scope.getAllInstances()).toHaveLength(2)
  })
})
