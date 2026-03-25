import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import type { ConfigData } from '../types/ipc'

// ── Pure helpers mirroring store logic ───────────────────────────────────────

function getValue(data: ConfigData, moduleId: string, fieldId: string): unknown {
  return data[moduleId]?.[fieldId]
}

function setValue(data: ConfigData, moduleId: string, fieldId: string, value: unknown): ConfigData {
  const next = { ...data, [moduleId]: { ...(data[moduleId] ?? {}), [fieldId]: value } }
  return next
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ConfigStore logic', () => {
  // Feature: browser-automation-layout, Property 3: config round-trip
  it('Property 3: setValue then getValue returns same value', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        fc.jsonValue(),
        (moduleId, fieldId, value) => {
          const data = setValue({}, moduleId, fieldId, value)
          return JSON.stringify(getValue(data, moduleId, fieldId)) === JSON.stringify(value)
        }
      ),
      { numRuns: 100 }
    )
  })

  // Feature: browser-automation-layout, Property 4: nested structure
  it('Property 4: config has nested moduleId > fieldId structure', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        fc.string(),
        (moduleId, fieldId, value) => {
          const data = setValue({}, moduleId, fieldId, value)
          return typeof data[moduleId] === 'object' && fieldId in data[moduleId]
        }
      ),
      { numRuns: 100 }
    )
  })

  // Feature: browser-automation-layout, Property 5: missing key returns undefined
  it('Property 5: missing config key returns undefined', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }),
        fc.string({ minLength: 1 }),
        (moduleId, fieldId) => {
          return getValue({}, moduleId, fieldId) === undefined
        }
      ),
      { numRuns: 100 }
    )
  })
})
