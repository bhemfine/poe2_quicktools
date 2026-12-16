// @vitest-environment happy-dom
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { InvokeChannel } from '../../src/shared/ipc'

let refuseUntil = 0
const invoke = vi.fn(async (channel: InvokeChannel, ..._args: unknown[]): Promise<unknown> => {
  void _args
  if (channel !== 'trade:search') return undefined
  if (Date.now() < refuseUntil)
    return { ok: false, error: { kind: 'rate-limited', message: 'limit', until: refuseUntil } }
  return { ok: true, data: { id: 'q1', total: 3, result: [] } }
})
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}
const { useTradeSearch } = await import('../../src/renderer/composables/useTradeSearch')

describe('trade search limit', () => {
  afterEach(() => vi.useRealTimers())

  it('runs the latest search again by itself once the wait is over', async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const scope = effectScope()
    const s = scope.run(() => useTradeSearch('t'))!
    refuseUntil = Date.now() + 20_000
    await s.runQuery({ q: 1 })
    expect(s.state.error?.kind).toBe('rate-limited')
    expect(invoke).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(19_000)
    expect(invoke).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(3_000)
    await flushPromises()
    expect(invoke).toHaveBeenCalledTimes(2)
    expect(s.state.error).toBeNull()
    expect(s.state.total).toBe(3)

    // Closing the window cancels a pending retry.
    refuseUntil = Date.now() + 20_000
    await s.runQuery({ q: 2 })
    scope.stop()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(invoke).toHaveBeenCalledTimes(3)
  })
})
