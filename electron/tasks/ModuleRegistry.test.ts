import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { ModuleRegistry } from './ModuleRegistry'
import type { TaskModule } from './types'

function makeModule(id: string, type: TaskModule['moduleType'] = 'action'): TaskModule {
  return {
    id,
    name: `Module ${id}`,
    params: [],
    moduleType: type,
    execute: async () => null,
  }
}

describe('ModuleRegistry', () => {
  it('register and get', () => {
    const reg = new ModuleRegistry()
    const mod = makeModule('a')
    reg.register(mod)
    expect(reg.get('a')).toBe(mod)
  })

  it('has returns true after register', () => {
    const reg = new ModuleRegistry()
    reg.register(makeModule('x'))
    expect(reg.has('x')).toBe(true)
    expect(reg.has('y')).toBe(false)
  })

  it('unregister removes module', () => {
    const reg = new ModuleRegistry()
    reg.register(makeModule('a'))
    reg.unregister('a')
    expect(reg.has('a')).toBe(false)
  })

  it('getAll returns all registered modules', () => {
    const reg = new ModuleRegistry()
    reg.register(makeModule('a'))
    reg.register(makeModule('b'))
    expect(reg.getAll()).toHaveLength(2)
  })

  it('getByType filters correctly', () => {
    const reg = new ModuleRegistry()
    reg.register(makeModule('a', 'action'))
    reg.register(makeModule('b', 'service'))
    reg.register(makeModule('c', 'config'))
    expect(reg.getByType('action')).toHaveLength(1)
    expect(reg.getByType('service')).toHaveLength(1)
  })

  // Feature: task-automation-engine, Property 1: 模块注册唯一性
  it('Property 1: registering same id twice keeps only one entry', () => {
    fc.assert(fc.property(
      fc.string({ minLength: 1 }),
      (id) => {
        const reg = new ModuleRegistry()
        const mod1 = makeModule(id)
        const mod2 = makeModule(id)
        reg.register(mod1)
        reg.register(mod2)
        // Only one entry with this id
        const all = reg.getAll().filter(m => m.id === id)
        expect(all).toHaveLength(1)
        // Latest registration wins
        expect(reg.get(id)).toBe(mod2)
      }
    ), { numRuns: 100 })
  })

  // Feature: task-automation-engine, Property 1: getAll length equals unique registered ids
  it('Property 1: getAll length equals number of unique ids registered', () => {
    fc.assert(fc.property(
      fc.uniqueArray(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 20 }),
      (ids) => {
        const reg = new ModuleRegistry()
        ids.forEach(id => reg.register(makeModule(id)))
        expect(reg.getAll()).toHaveLength(ids.length)
      }
    ), { numRuns: 100 })
  })
})
