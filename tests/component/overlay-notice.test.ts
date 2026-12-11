// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke: async () => undefined,
  on: () => () => {},
}
const { useOverlayStore } = await import('../../src/renderer/stores/overlay')

const attached = { attached: true, gameActive: true, interactive: false, hasAccess: true }

describe('overlay notices', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('are dropped while no game window is attached (nobody would see them)', () => {
    const store = useOverlayStore()
    store.showNotice({ level: 'info', message: 'League changed' })
    expect(store.notice).toBeNull()
  })

  it('disappear after 2.5 s', () => {
    vi.useFakeTimers()
    try {
      const store = useOverlayStore()
      store.state = attached
      store.showNotice({ level: 'info', message: 'hello' })
      expect(store.notice?.message).toBe('hello')
      vi.advanceTimersByTime(2500)
      expect(store.notice).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a message whose time is up is cleared when the overlay comes back, even if its timer never ran', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const store = useOverlayStore()
      store.state = attached
      store.showNotice({ level: 'info', message: 'stale' })
      store.state = { ...attached, gameActive: false } // alt-tab: overlay hidden, no redraws
      await nextTick()
      expect(store.notice?.message).toBe('stale') // still inside its 2.5 s
      vi.setSystemTime(Date.now() + 14 * 60 * 1000)
      store.state = attached // back in the game 14 minutes later
      await nextTick()
      expect(store.notice).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
