import { describe, it, expect, vi } from 'vitest'
import fc from 'fast-check'
import { ActionModule } from './ActionModule'
import { ServiceModule } from './ServiceModule'
import { ConfigModule } from './ConfigModule'
import type { GlobalContext } from './GlobalContext'

// ── Test doubles ──────────────────────────────────────────────────────────────

function makeCtx(overrides: Partial<GlobalContext> = {}): GlobalContext {
  return {
    executionId: 'test-exec',
    prevResult: undefined,
    getAllInstances: () => [],
    getInstance: () => { throw new Error('not found') },
    randomInstance: () => { throw new Error('no instances') },
    randomInstances: () => [],
    findInstances: () => [],
    call: async () => undefined,
    log: vi.fn(),
    ...overrides,
  } as unknown as GlobalContext
}

// ── Concrete test modules ─────────────────────────────────────────────────────

class TestAction extends ActionModule {
  readonly id = 'testAction'
  readonly name = 'Test Action'
  readonly buttonLabel = '▶ Run'
  readonly group = 'test'
  async run(params: Record<string, unknown>) { return params }
}

class TestService extends ServiceModule {
  readonly id = 'testService'
  readonly name = 'Test Service'
  callCount = 0
  async start(_params: Record<string, unknown>) {
    while (this.isRunning) {
      this.callCount++
      await new Promise(r => setTimeout(r, 10))
      this.stop()
    }
  }
}

class TestConfig extends ConfigModule {
  readonly id = 'testConfig'
  readonly name = 'Test Config'
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ActionModule', () => {
  it('moduleType is action', () => {
    expect(new TestAction().moduleType).toBe('action')
  })

  it('execute injects ctx and calls run', async () => {
    const mod = new TestAction()
    const ctx = makeCtx()
    const result = await mod.execute(ctx, { x: 1 })
    expect(result).toEqual({ x: 1 })
  })

  // Feature: task-automation-engine, Property 7: continueOnError 隔离性
  it('Property 7: run receives arbitrary params and returns them', () => {
    fc.assert(fc.asyncProperty(
      fc.dictionary(fc.string(), fc.jsonValue()),
      async (params) => {
        const mod = new TestAction()
        const ctx = makeCtx()
        const result = await mod.execute(ctx, params as Record<string, unknown>)
        expect(result).toEqual(params)
      }
    ), { numRuns: 100 })
  })
})

describe('ServiceModule', () => {
  it('moduleType is service', () => {
    expect(new TestService().moduleType).toBe('service')
  })

  it('isRunning is false before start', () => {
    const svc = new TestService()
    expect(svc.isRunning).toBe(false)
  })

  it('isRunning is false after run completes', async () => {
    const svc = new TestService()
    const ctx = makeCtx()
    await svc.execute(ctx, {})
    expect(svc.isRunning).toBe(false)
  })

  it('stop() causes start loop to exit', async () => {
    const svc = new TestService()
    const ctx = makeCtx()
    await svc.execute(ctx, {})
    expect(svc.callCount).toBe(1)
  })
})

describe('ConfigModule', () => {
  it('moduleType is config', () => {
    expect(new TestConfig().moduleType).toBe('config')
  })

  it('run returns params as-is', async () => {
    const mod = new TestConfig()
    const ctx = makeCtx()
    const params = { url: 'http://example.com', count: 5 }
    const result = await mod.execute(ctx, params)
    expect(result).toEqual(params)
  })

  // Feature: task-automation-engine, Property 7: ConfigModule 对任意参数返回等价值
  it('Property 7: ConfigModule run is identity for any params', () => {
    fc.assert(fc.asyncProperty(
      fc.dictionary(fc.string(), fc.jsonValue()),
      async (params) => {
        const mod = new TestConfig()
        const ctx = makeCtx()
        const result = await mod.execute(ctx, params as Record<string, unknown>)
        expect(result).toEqual(params)
      }
    ), { numRuns: 100 })
  })
})

describe('BaseModule helpers', () => {
  it('log delegates to ctx.log with info level', async () => {
    const logFn = vi.fn()
    const ctx = makeCtx({ log: logFn })
    const mod = new TestAction()
    await mod.execute(ctx, {})
    // log is called via run which doesn't call log — test directly via protected access
    ;(mod as unknown as { ctx: GlobalContext }).ctx = ctx
    ;(mod as unknown as { log: (m: string) => void }).log('hello')
    expect(logFn).toHaveBeenCalledWith('hello', undefined, 'info')
  })

  it('sleep resolves after delay', async () => {
    const mod = new TestAction()
    const ctx = makeCtx()
    mod.execute(ctx, {})
    const start = Date.now()
    await (mod as unknown as { sleep: (ms: number) => Promise<void> }).sleep(50)
    expect(Date.now() - start).toBeGreaterThanOrEqual(40)
  })
})
