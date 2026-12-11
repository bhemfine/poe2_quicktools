// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeChannel } from '../../src/shared/ipc'
import { PriceIndex } from '../../src/shared/pricing/ninja'
import type { NinjaExchange, NinjaItemOverview } from '../../src/shared/schemas'
import { defaultSettings } from '../../src/shared/settings'
import currency from '../fixtures/api/ninja-exchange-currency.json'
import uniques from '../fixtures/api/ninja-uniques-armours.json'

const invoke = vi.fn(async (channel: InvokeChannel): Promise<unknown> =>
  channel === 'overlay:activate' ? undefined : null,
)
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}

const { useEconomyStore } = await import('../../src/renderer/stores/economy')
const { useSettingsStore } = await import('../../src/renderer/stores/settings')
const RewardsHud = (await import('../../src/renderer/components/RewardsHud.vue')).default

const exchange = (items: Array<[string, number]>) =>
  ({
    core: { rates: {}, primary: 'divine' },
    lines: items.map(([n, v]) => ({ id: n, primaryValue: v })),
    items: items.map(([n]) => ({ id: n, name: n, detailsId: n.toLowerCase() })),
  }) as unknown as NinjaExchange

const omens = Array.from({ length: 12 }, (_, i): [string, number] => [`Omen ${i}`, 12 - i])

describe('F5 poe.ninja price search', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    invoke.mockClear()
    const economy = useEconomyStore()
    economy.prices = new PriceIndex({
      league: 'Forbidden Rites',
      leagueSlug: 'forbiddenrites',
      fetchedAt: Date.now(),
      exchange: {
        Currency: currency as NinjaExchange,
        Ritual: exchange([['Omen of Light', 50], ['Omen of Annulment', 3], ...omens]),
        Expedition: exchange([['Exotic Coinage', 0.2]]),
      },
      uniques: { UniqueArmours: uniques as NinjaItemOverview },
      errors: {},
    })
    economy.league = { league: 'Forbidden Rites', candidates: [], all: [], needsPick: false }
    useSettingsStore().settings = defaultSettings()
  })

  it('never uses the trade site, and the search box is ready to type in', async () => {
    const w = mount(RewardsHud, { attachTo: document.body })
    await flushPromises()
    const channels = invoke.mock.calls.map((c) => c[0])
    expect(channels).toEqual(['overlay:activate'])
    expect(document.activeElement).toBe(w.find('input[aria-label="Search poe.ninja"]').element)
    w.unmount()
  })

  it('empty box: the most valuable Ritual omens and Expedition items', async () => {
    const w = mount(RewardsHud)
    await flushPromises()
    expect(w.text()).toContain('Ritual omens')
    expect(w.text()).toContain('Omen of Light')
    expect(w.text()).toContain('Exotic Coinage')
    const names = w.findAll('li a').map((x) => x.text())
    expect(names).toContain('Omen 5')
    expect(names).not.toContain('Omen 11') // only the 8 most valuable
  })

  it('finds any poe.ninja item by name: names starting with it first, then by value', async () => {
    const w = mount(RewardsHud)
    await flushPromises()
    const box = w.find('input[aria-label="Search poe.ninja"]')
    await box.setValue('omen')
    const rows = w.findAll('[data-test="results"] tr').map((r) => r.text())
    expect(rows[0]).toContain('Omen of Light')
    expect(rows[0]).toContain('Omen')
    expect(rows.some((r) => r.includes('Omen 11'))).toBe(true) // searching shows every match

    await box.setValue('annul')
    expect(w.find('[data-test="results"]').text()).toContain('Omen of Annulment')

    await box.setValue('exalted')
    const ex = w.find('[data-test="results"] tr')
    expect(ex.text()).toContain('Exalted Orb')
    expect(ex.find('a').attributes('href')).toContain('poe.ninja/poe2/economy/forbiddenrites/')

    await box.setValue('zzz')
    expect(w.text()).toContain('Nothing on poe.ninja matches "zzz"')
  })

  it('finds uniques too, with their base type', async () => {
    const name = (uniques as { lines: Array<{ name: string; baseType?: string }> }).lines[0]
    const w = mount(RewardsHud)
    await flushPromises()
    await w.find('input[aria-label="Search poe.ninja"]').setValue(name.name.slice(0, 6))
    const row = w.findAll('[data-test="results"] tr').find((r) => r.text().includes(name.name))!
    expect(row.text()).toContain('Unique armour')
    if (name.baseType) expect(row.text()).toContain(name.baseType)
  })
})
