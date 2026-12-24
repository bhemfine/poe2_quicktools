// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeChannel } from '../../src/shared/ipc'
import { PriceIndex } from '../../src/shared/pricing/ninja'
import type { NinjaExchange } from '../../src/shared/schemas'
import { defaultSettings, type Settings, type SettingsPatch } from '../../src/shared/settings'

const HOUR = 3_600_000
let stored: Settings = defaultSettings()
const invoke = vi.fn(async (channel: InvokeChannel, patch?: unknown): Promise<unknown> => {
  if (channel !== 'settings:update') return null
  // Real IPC copies with structured clone, which throws on Vue proxies.
  stored = { ...stored, ...structuredClone(patch as SettingsPatch) }
  return stored
})
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}

const { useEconomyStore } = await import('../../src/renderer/stores/economy')
const { useSettingsStore } = await import('../../src/renderer/stores/settings')
const ConverterHud = (await import('../../src/renderer/components/ConverterHud.vue')).default

const now = 500 * HOUR
const lines: Array<[string, string, number, Array<number | null>]> = [
  ['divine', 'Divine Orb', 1, [null, null, null, null, null, 0, 0]],
  ['exalted', 'Exalted Orb', 0.0125, [null, null, null, null, null, 0, -50]],
  ['chaos', 'Chaos Orb', 0.05, [null, null, null, null, null, 0, 0]],
]

describe('currency converter', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    invoke.mockClear()
    stored = defaultSettings()
    useSettingsStore().settings = stored
    useEconomyStore().prices = new PriceIndex({
      league: 'Conquerors of Wraeclast',
      leagueSlug: 'conquerors',
      fetchedAt: now,
      exchange: {
        Currency: {
          core: { rates: { exalted: 80, chaos: 20 }, primary: 'divine' },
          lines: lines.map(([id, , v, data]) => ({
            id,
            primaryValue: v,
            sparkline: { totalChange: data[6], data },
          })),
          items: lines.map(([id, name]) => ({ id, name, detailsId: id })),
        } as unknown as NinjaExchange,
      },
      uniques: {},
      errors: {},
      history: [
        { t: now - 12 * HOUR, v: { exalted: 0.02, chaos: 0.05 } },
        { t: now - 6 * HOUR, v: { exalted: 0.016, chaos: 0.05 } },
      ],
    })
  })

  it('adds a pair (the patch reaches IPC as plain data) and then shows it as saved', async () => {
    const w = mount(ConverterHud)
    await w.find('select[aria-label="To currency"]').setValue('chaos')
    expect(w.text()).toContain('+ Add this pair')
    await w.find('button.underline').trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('settings:update', {
      favouritePairs: [
        { from: 'divine', to: 'exalted' },
        { from: 'exalted', to: 'chaos' },
        { from: 'divine', to: 'chaos' },
      ],
    })
    expect(w.findAll('li')).toHaveLength(3)
    expect(w.text()).toContain('★ Saved')
    expect(w.text()).not.toContain('+ Add this pair')
  })

  it('offers every poe.ninja group, not only Currency', async () => {
    const economy = useEconomyStore()
    const snapshot = economy.prices!.snapshot
    economy.prices = new PriceIndex({
      ...snapshot,
      exchange: {
        ...snapshot.exchange,
        Forgemarks: {
          core: { rates: {}, primary: 'divine' },
          lines: [{ id: 'crimson-iron', primaryValue: 0.5 }],
          items: [{ id: 'crimson-iron', name: 'Crimson Iron', detailsId: 'crimson-iron' }],
        } as unknown as NinjaExchange,
      },
    })
    const w = mount(ConverterHud)
    const from = w.find('select[aria-label="From currency"]')
    expect(from.findAll('optgroup').map((g) => g.attributes('label'))).toEqual([
      'Currency',
      'Forgemarks & Bloodmarks',
    ])
    await from.setValue('crimson-iron')
    expect(w.find('b').text()).toBe('40.0') // 0.5 Divine at 80 Exalted each
    await w.find('select[aria-label="To currency"]').setValue('crimson-iron')
    expect(w.text()).toContain('Crimson Iron')
  })

  it('removes a pair', async () => {
    const w = mount(ConverterHud)
    await w.findAll('button[aria-label="Remove pair"]')[1].trigger('click')
    await flushPromises()
    expect(stored.favouritePairs).toEqual([{ from: 'divine', to: 'exalted' }])
    expect(w.findAll('li')).toHaveLength(1)
  })

  it('shows a day chart from saved samples and a week chart from poe.ninja', async () => {
    const w = mount(ConverterHud)
    // Day: 50 → 62.5 → 80 Exalted per Divine.
    expect(w.find('[data-test="rate-chart"] path').exists()).toBe(true)
    expect(w.find('[data-test="rate-chart"]').text()).toContain('▲ 60.0%')
    await w.findAll('[role="tab"]')[1].trigger('click')
    // Week: 40 yesterday → 80 now.
    expect(w.find('[data-test="rate-chart"]').text()).toContain('▲ 100.0%')
  })

  it('explains an empty day chart', async () => {
    const economy = useEconomyStore()
    economy.prices = new PriceIndex({ ...economy.prices!.snapshot, history: [] })
    const w = mount(ConverterHud)
    expect(w.find('[data-test="rate-chart"] path').exists()).toBe(false)
    expect(w.text()).toContain('No day chart yet')
  })
})
