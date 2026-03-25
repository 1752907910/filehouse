// Feature: task-automation-engine, Property 5: 脚本持久化往返一致性
// Feature: task-automation-engine, Property 6: 调度配置持久化往返一致性
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fc from 'fast-check'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { ScriptStore } from './ScriptStore'
import type { Script, ScheduleConfig } from './types'

// ── Arbitraries ───────────────────────────────────────────────────────────────

const arbScript = (): fc.Arbitrary<Script> =>
  fc.record({
    id: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    // 不生成 undefined，JSON 序列化后 undefined 字段会消失
    steps: fc.array(
      fc.record({
        id: fc.uuid(),
        moduleId: fc.string({ minLength: 1, maxLength: 20 }),
        // 只生成 JSON 安全的值（排除 -0、undefined、NaN、Infinity）
        // 使用 fc.double({ noNaN: true, noDefaultInfinity: true }) 避免非有限数
        // 用 JSON round-trip 规范化，确保 -0 → 0
        params: fc.dictionary(
          fc.string({ minLength: 1, maxLength: 10 }).filter(s => s !== '__proto__'),
          fc.oneof(
            fc.string(),
            fc.integer(),
            fc.boolean(),
            fc.constant(null),
            fc.array(fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null)))
          )
        ),
      }),
      { maxLength: 5 }
    ),
    createdAt: fc.integer({ min: 0 }),
    updatedAt: fc.integer({ min: 0 }),
  }) as fc.Arbitrary<Script>

const arbSchedule = (): fc.Arbitrary<ScheduleConfig> =>
  fc.record({
    id: fc.uuid(),
    scriptId: fc.uuid(),
    name: fc.string({ minLength: 1, maxLength: 40 }),
    intervalMs: fc.option(fc.integer({ min: 1000, max: 86400000 }), { nil: undefined }),
    enabled: fc.boolean(),
    lastRunAt: fc.option(fc.integer({ min: 0 }), { nil: undefined }),
    nextRunAt: fc.option(fc.integer({ min: 0 }), { nil: undefined }),
  }) as fc.Arbitrary<ScheduleConfig>

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ScriptStore', () => {
  let tmpDir: string
  let store: ScriptStore

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'script-store-test-'))
    store = new ScriptStore(tmpDir)
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  // Property 5: 脚本持久化往返一致性
  it('Property 5: saveScript → loadScript 往返等价', () => {
    fc.assert(
      fc.property(arbScript(), (script) => {
        store.saveScript(script)
        const loaded = store.loadScript(script.id)
        expect(loaded).toEqual(script)
      }),
      { numRuns: 100 }
    )
  })

  it('Property 5b: saveScript → loadAll 包含该脚本', () => {
    fc.assert(
      fc.property(fc.array(arbScript(), { minLength: 1, maxLength: 5 }), (scripts) => {
        // fresh store per iteration to avoid accumulation
        const iterStore = new ScriptStore(tmpDir)
        const unique = [...new Map(scripts.map(s => [s.id, s])).values()]
        for (const s of unique) iterStore.saveScript(s)
        const all = iterStore.loadAll()
        for (const s of unique) {
          expect(all.find(a => a.id === s.id)).toEqual(s)
        }
        // cleanup
        for (const s of unique) iterStore.deleteScript(s.id)
      }),
      { numRuns: 50 }
    )
  })

  it('deleteScript 后 loadScript 返回 null', () => {
    fc.assert(
      fc.property(arbScript(), (script) => {
        store.saveScript(script)
        store.deleteScript(script.id)
        expect(store.loadScript(script.id)).toBeNull()
      }),
      { numRuns: 100 }
    )
  })

  // Property 6: 调度配置持久化往返一致性
  it('Property 6: saveSchedules → loadSchedules 往返等价', () => {
    fc.assert(
      fc.property(fc.array(arbSchedule(), { maxLength: 10 }), (schedules) => {
        store.saveSchedules(schedules)
        const loaded = store.loadSchedules()
        expect(loaded).toEqual(schedules)
      }),
      { numRuns: 100 }
    )
  })

  it('loadAll on empty store returns []', () => {
    expect(store.loadAll()).toEqual([])
  })

  it('loadSchedules on empty store returns []', () => {
    expect(store.loadSchedules()).toEqual([])
  })
})
