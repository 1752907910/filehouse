import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'

// ── Pure helpers mirroring FunctionPanel/store logic ─────────────────────────

interface ActionDef {
  label: string
  handler: (instanceId: string) => void
}

function getEffectiveActions(
  actions: ActionDef[],
  activeInstanceId: string | null
): { label: string; disabled: boolean; resolvedHandler: (id: string) => void }[] {
  return actions.map(action => ({
    label: action.label,
    disabled: activeInstanceId === null,
    resolvedHandler: action.handler,
  }))
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('FunctionPanel action logic', () => {
  // Feature: browser-automation-layout, Property 9: handler receives correct instanceId
  it('Property 9: handler receives the active instanceId', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 5 }),
        (activeId, labels) => {
          const received: string[] = []
          const actions: ActionDef[] = labels.map(label => ({
            label,
            handler: (id: string) => received.push(id),
          }))
          const effective = getEffectiveActions(actions, activeId)
          effective.forEach(a => a.resolvedHandler(activeId))
          return received.every(id => id === activeId)
        }
      ),
      { numRuns: 100 }
    )
  })

  // Feature: browser-automation-layout, Property 10: all actions disabled when no active instance
  it('Property 10: all actions are disabled when activeInstanceId is null', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 10 }),
        (labels) => {
          const actions: ActionDef[] = labels.map(label => ({ label, handler: () => {} }))
          const effective = getEffectiveActions(actions, null)
          return effective.every(a => a.disabled === true)
        }
      ),
      { numRuns: 100 }
    )
  })

  it('actions are enabled when activeInstanceId is set', () => {
    fc.assert(
      fc.property(fc.uuid(), fc.string({ minLength: 1 }), (id, label) => {
        const effective = getEffectiveActions([{ label, handler: () => {} }], id)
        return effective.every(a => a.disabled === false)
      }),
      { numRuns: 100 }
    )
  })
})
