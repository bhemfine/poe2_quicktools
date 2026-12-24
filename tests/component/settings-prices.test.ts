// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeChannel } from '../../src/shared/ipc'
import { PriceIndex } from '../../src/shared/pricing/ninja'
import { BUNDLED_CONFIG } from '../../src/shared/remote-config'
import type { NinjaExchange } from '../../src/shared/schemas'
import { defaultSettings } from '../../src/shared/settings'

const status = {
  trade: 'ready',
  ninja: 'ready',
  ninjaUpdatedAt: Date.now(),
  ninjaErrors: {
    PrecursorTablets: 'poe.ninja PrecursorTablets: no lines (invalid type or league)',
    Runes: 'HTTP 503',
  },
}
const invoke = vi.fn(async (channel: InvokeChannel, ..._args: unknown[]): Promise<unknown> => {
  void _args
  if (channel === 'settings:get' || channel === 'settings:update') return defaultSettings()
  if (channel === 'data:get-status') return status
  if (channel === 'config:get') return BUNDLED_CONFIG
  if (channel === 'update:get-status') return { state: 'disabled', reason: '' }
  if (channel === 'hotkeys:get-status') return {}
  if (channel === 'ratelimit:get') return []
  if (channel === 'league:get')
    return { league: 'Standard', candidates: [], all: ['Standard'], needsPick: false }
  return null
})
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}

const { useEconomyStore } = await import('../../src/renderer/stores/economy')
const SettingsApp = (await import('../../src/renderer/settings/SettingsApp.vue')).default

describe('Settings: poe.ninja prices', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    invoke.mockClear()
  })

  it('pulls prices on request, sets the interval, and lists the groups', async () => {
    const w = mount(SettingsApp)
    await flushPromises()
    const economy = useEconomyStore()
    economy.prices = new PriceIndex({
      league: 'Standard',
      leagueSlug: 'standard',
      fetchedAt: Date.now(),
      exchange: {
        Forgemarks: {
          core: { rates: {}, primary: 'divine' },
          lines: [{ id: 'crimson-iron', primaryValue: 0.5 }],
          items: [{ id: 'crimson-iron', name: 'Crimson Iron', detailsId: 'crimson-iron' }],
        } as unknown as NinjaExchange,
      },
      uniques: {},
      errors: {},
    })
    await flushPromises()
    const section = w.find('[data-test="ninja-prices"]')
    expect(section.text()).toContain('Forgemarks & Bloodmarks: 1')
    expect(section.text()).toContain('no prices right now for: Precursor Tablets')
    expect(section.find('ul.text-amber-300').text()).toBe('Runes: HTTP 503') // only real problems

    await section.find('button').trigger('click')
    expect(invoke).toHaveBeenCalledWith('data:refresh-prices')
    await section.find('select').setValue('0')
    expect(invoke).toHaveBeenCalledWith('settings:update', { priceRefreshMinutes: 0 })

    economy.status = { ...economy.status, ninja: 'loading' }
    await flushPromises()
    expect(section.find('button').attributes('disabled')).toBeDefined()
    expect(section.find('button').text()).toContain('Pulling prices')
  })
})
