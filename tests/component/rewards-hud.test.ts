// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeChannel } from '../../src/shared/ipc'
import { PriceIndex } from '../../src/shared/pricing/ninja'
import { RUNESHAPE_REWARDS } from '../../src/shared/pricing/rewards'
import type { NinjaExchange } from '../../src/shared/schemas'
import { defaultSettings } from '../../src/shared/settings'
import currency from '../fixtures/api/ninja-exchange-currency.json'

/** Exalted price per gem for the fake trade site; Grim Pillars L20 is the most valuable. */
const EX: Record<string, number> = { 'Grim Pillars': 300, 'Scouring Flame': 40 }
let searches: Array<{ type: string; group: string }> = []

const invoke = vi.fn(async (channel: InvokeChannel, ...args: unknown[]): Promise<unknown> => {
  if (channel === 'trade:search') {
    const q = args[0] as { query: { type: string; filters: { misc_filters: { filters: object } } } }
    searches.push({ type: q.query.type, group: args[1] as string })
    const l20 = 'gem_level' in q.query.filters.misc_filters.filters
    return { ok: true, data: { id: `${q.query.type}|${l20}`, result: ['a', 'b', 'c'], total: 12 } }
  }
  if (channel === 'trade:fetch') {
    const [type, l20] = (args[1] as string).split('|')
    const base = (EX[type] ?? 2) * (l20 === 'true' ? 1 : 0.1)
    return {
      ok: true,
      data: {
        result: (args[0] as string[]).map((id, i) => ({
          id,
          listing: { price: { amount: base + i, currency: 'exalted' }, account: { name: 's' } },
          item: {},
        })),
      },
    }
  }
  return undefined
})
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke,
  on: () => () => {},
}

const { useEconomyStore } = await import('../../src/renderer/stores/economy')
const { useSettingsStore } = await import('../../src/renderer/stores/settings')
const { useRewardsStore } = await import('../../src/renderer/stores/rewards')
const RewardsHud = (await import('../../src/renderer/components/RewardsHud.vue')).default

describe('reward prices', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    searches = []
    invoke.mockClear()
    const economy = useEconomyStore()
    economy.prices = new PriceIndex({
      league: 'Forbidden Rites',
      leagueSlug: 'forbiddenrites',
      fetchedAt: Date.now(),
      exchange: { Currency: currency as NinjaExchange },
      uniques: {},
      errors: {},
    })
    economy.league = { league: 'Forbidden Rites', candidates: [], all: [], needsPick: false }
    useSettingsStore().settings = defaultSettings()
  })

  it('prices every reward one at a time and ranks the most valuable first', async () => {
    const w = mount(RewardsHud)
    await flushPromises()
    expect(searches).toHaveLength(RUNESHAPE_REWARDS.length)
    expect(new Set(searches.map((s) => s.group))).toEqual(new Set(['rewards']))
    const rows = w.findAll('tbody tr')
    expect(rows[0].text()).toContain('★ Best')
    expect(rows[0].text()).toContain('Skill Level 20: Grim Pillars')
    // Level 1 Grim Pillars (30 ex) beats Scouring Flame (4 ex).
    expect(rows[1].text()).toContain('Skill: Grim Pillars')
    expect(rows[2].text()).toContain('Support: Scouring Flame')
    expect(rows[0].find('a').attributes('href')).toContain('/trade2/search/poe2/Forbidden%20Rites/')
  })

  it('reopening within 30 minutes reuses the prices; Refresh searches again', async () => {
    const before = mount(RewardsHud)
    await flushPromises()
    before.unmount()
    const first = searches.length
    expect(first).toBe(RUNESHAPE_REWARDS.length)
    const w = mount(RewardsHud)
    await flushPromises()
    expect(searches.length).toBe(first)
    await w
      .findAll('button')
      .find((b) => b.text() === 'Refresh')!
      .trigger('click')
    await flushPromises()
    expect(searches.length).toBe(first + RUNESHAPE_REWARDS.length)
  })

  it('closing the list stops the searches still to come', async () => {
    const w = mount(RewardsHud)
    w.unmount()
    await flushPromises()
    expect(searches.length).toBeLessThan(RUNESHAPE_REWARDS.length)
    expect(useRewardsStore().checking).toBeNull()
  })

  it('lists Ritual omens from poe.ninja and finds any of them by name', async () => {
    const economy = useEconomyStore()
    const exchange = (items: Array<[string, number]>) => ({
      core: { rates: {}, primary: 'divine' },
      lines: items.map(([n, v]) => ({ id: n, primaryValue: v })),
      items: items.map(([n]) => ({ id: n, name: n, detailsId: n })),
    })
    const omens = Array.from({ length: 12 }, (_, i): [string, number] => [`Omen ${i}`, 12 - i])
    economy.prices = new PriceIndex({
      ...economy.prices!.snapshot,
      exchange: {
        ...economy.prices!.snapshot.exchange,
        Ritual: exchange([['Omen of Light', 50], ...omens]) as unknown as NinjaExchange,
      },
    })
    const w = mount(RewardsHud)
    await flushPromises()
    expect(w.text()).toContain('Ritual omens')
    expect(w.text()).toContain('Omen of Light')
    expect(w.text()).not.toContain('Omen 11') // only the 8 most valuable until you search
    await w.find('input[aria-label="Find a reward"]').setValue('omen 11')
    expect(w.text()).toContain('Omen 11')
    expect(w.text()).not.toContain('Omen of Light')
    await w.find('input[aria-label="Find a reward"]').setValue('zzz')
    expect(w.text()).toContain('Nothing on poe.ninja matches "zzz"')
  })

  it('a rate limit pauses the run with a plain message', async () => {
    invoke.mockImplementationOnce(async () => ({
      ok: false,
      error: { kind: 'rate-limited', message: 'Rate limit reached – waiting.', until: 0 },
    }))
    const w = mount(RewardsHud)
    await flushPromises()
    expect(searches).toHaveLength(0)
    expect(w.text()).toContain('Paused: Rate limit reached')
  })
})
