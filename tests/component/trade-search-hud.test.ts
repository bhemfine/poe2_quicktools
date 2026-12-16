// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeChannel } from '../../src/shared/ipc'
import { defaultSettings } from '../../src/shared/settings'
import type { TradeData } from '../../src/shared/trade-data'

const invoke = vi.fn(async (channel: InvokeChannel, ..._args: unknown[]): Promise<unknown> => {
  void _args
  if (channel === 'trade:search') return { ok: true, data: { id: 'abc', total: 0, result: [] } }
  return undefined
})
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}

const { useEconomyStore } = await import('../../src/renderer/stores/economy')
const { useSettingsStore } = await import('../../src/renderer/stores/settings')
const TradeSearchHud = (await import('../../src/renderer/components/TradeSearchHud.vue')).default

describe('F3 trade search', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    invoke.mockClear()
    useSettingsStore().settings = defaultSettings()
    const economy = useEconomyStore()
    economy.trade = {
      items: {
        result: [
          { id: 'gem', label: 'Gems', entries: [{ type: 'Grim Feast' }, { type: 'Grim Pillars' }] },
          {
            id: 'accessory',
            label: 'Accessories',
            entries: [{ type: 'Gold Ring', name: 'Andvarius', flags: { unique: true } }],
          },
        ],
      },
    } as unknown as TradeData
    economy.league = {
      league: 'Conquerors of Wraeclast',
      candidates: [],
      all: [],
      needsPick: false,
    }
  })

  it('never searches while typing; picking a name makes one search', async () => {
    const w = mount(TradeSearchHud, { attachTo: document.body })
    await flushPromises()
    const box = w.find('input[aria-label="Trade search name"]')
    expect(document.activeElement).toBe(box.element)
    await box.setValue('grim')
    expect(w.findAll('[role="option"]').map((o) => o.text())).toEqual([
      'Grim FeastGem',
      'Grim PillarsGem',
    ])
    expect(invoke.mock.calls.filter((c) => c[0] === 'trade:search')).toHaveLength(0)

    await box.trigger('keydown', { key: 'ArrowDown' })
    await box.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    const searches = invoke.mock.calls.filter((c) => c[0] === 'trade:search')
    expect(searches).toHaveLength(1)
    expect((searches[0][1] as { query: { type: string } }).query.type).toBe('Grim Pillars')
    expect(w.text()).toContain('0 Instant Buyout')
    expect(w.text()).toContain('Gem level')

    // Choosing a level searches again for exactly that level, once the choice settles.
    vi.useFakeTimers()
    const select = w.find('select[aria-label="Gem level"]')
    await select.setValue('19')
    await select.setValue('18')
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    await flushPromises()
    const again = invoke.mock.calls.filter((c) => c[0] === 'trade:search')
    expect(again).toHaveLength(2)
    expect(
      (again[1][1] as { query: { filters: { misc_filters: { filters: unknown } } } }).query.filters
        .misc_filters.filters,
    ).toEqual({ corrupted: { option: 'false' }, gem_level: { min: 18, max: 18 } })
    w.unmount()
  })

  it('searches a unique by name and base, and says when nothing matches', async () => {
    const w = mount(TradeSearchHud)
    const box = w.find('input[aria-label="Trade search name"]')
    await box.setValue('zzz')
    expect(w.find('[data-test="no-match"]').exists()).toBe(true)
    await box.setValue('andv')
    await w.find('[role="option"]').trigger('click')
    await flushPromises()
    const q = invoke.mock.calls.find((c) => c[0] === 'trade:search')![1] as {
      query: { name: string; type: string }
    }
    expect([q.query.name, q.query.type]).toEqual(['Andvarius', 'Gold Ring'])
    expect(w.text()).not.toContain('Gem level')
  })
})
