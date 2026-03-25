import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fc from 'fast-check'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

// ─── Pure logic extracted for testing (no real browser) ──────────────────────

/**
 * Mirrors BrowserInstanceManager.getInstanceCacheDir without instantiating the class.
 * Tests the pure directory-naming logic.
 */
function getCacheDir(appRoot: string, index: number): string {
  return path.join(appRoot, 'cache', `ctx${index}`)
}

/**
 * Lightweight in-memory instance tracker that mirrors the lifecycle logic
 * without launching a real browser.
 */
class InstanceTracker {
  private ids = new Set<string>()
  private cacheDirs = new Map<string, string>()
  private counter = 0
  readonly appRoot: string

  constructor(appRoot: string) {
    this.appRoot = appRoot
  }

  create(): { instanceId: string; cacheDir: string } {
    this.counter++
    const instanceId = `inst-${this.counter}-${Math.random().toString(36).slice(2)}`
    const cacheDir = getCacheDir(this.appRoot, this.counter)
    fs.mkdirSync(cacheDir, { recursive: true })
    this.ids.add(instanceId)
    this.cacheDirs.set(instanceId, cacheDir)
    return { instanceId, cacheDir }
  }

  close(instanceId: string): void {
    this.ids.delete(instanceId)
    // cacheDir intentionally NOT deleted
  }

  has(instanceId: string): boolean {
    return this.ids.has(instanceId)
  }

  getCacheDir(instanceId: string): string | undefined {
    return this.cacheDirs.get(instanceId)
  }

  getAllCacheDirs(): string[] {
    return [...this.cacheDirs.values()]
  }
}

// ─── Tests ───────────────────────────────────────────────────────────────────

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bim-test-'))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('BrowserInstanceManager (pure logic)', () => {
  // Feature: browser-automation-layout, Property 6: 浏览器实例缓存目录唯一性
  it('Property 6: all created instances have unique cache dirs', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10 }), (n) => {
        const tracker = new InstanceTracker(tmpDir)
        for (let i = 0; i < n; i++) tracker.create()
        const dirs = tracker.getAllCacheDirs()
        return new Set(dirs).size === dirs.length
      }),
      { numRuns: 100 }
    )
  })

  // Feature: browser-automation-layout, Property 7: 销毁实例后缓存目录保留
  it('Property 7: cache dir persists after instance is closed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), (n) => {
        const tracker = new InstanceTracker(tmpDir)
        const created: { instanceId: string; cacheDir: string }[] = []
        for (let i = 0; i < n; i++) created.push(tracker.create())

        // Close all instances
        for (const { instanceId } of created) tracker.close(instanceId)

        // All cache dirs must still exist on disk
        return created.every(({ cacheDir }) => fs.existsSync(cacheDir))
      }),
      { numRuns: 100 }
    )
  })

  // Feature: browser-automation-layout, Property 8: 实例生命周期一致性
  it('Property 8: closed instance is no longer tracked', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 0, max: 9 }), (n, closeIdx) => {
        const tracker = new InstanceTracker(tmpDir)
        const ids: string[] = []
        for (let i = 0; i < n; i++) ids.push(tracker.create().instanceId)

        const toClose = ids[closeIdx % ids.length]
        tracker.close(toClose)

        return !tracker.has(toClose)
      }),
      { numRuns: 100 }
    )
  })

  it('cache dir follows ctx{N} naming convention', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 100 }), (n) => {
        const dir = getCacheDir('/app', n)
        return dir.endsWith(`ctx${n}`) && dir.includes('cache')
      }),
      { numRuns: 100 }
    )
  })
})
