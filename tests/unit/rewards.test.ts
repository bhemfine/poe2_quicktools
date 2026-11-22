import { describe, expect, it } from 'vitest'
import type { Listing } from '../../src/shared/pricing/listings'
import { RUNESHAPE_REWARDS, rewardQuery, summarizeReward } from '../../src/shared/pricing/rewards'
import type { TradeItems } from '../../src/shared/schemas'
import { apiFixture } from '../helpers'

describe('runeshape rewards', () => {
  it('lists the rewards as the game words them, every gem known to the trade site', () => {
    const labels = RUNESHAPE_REWARDS.map((r) => r.label)
    expect(labels).toEqual(
      expect.arrayContaining([
        'Skill Level 20: Remnants of Kalguur',
        'Skill Level 20: Grim Pillars',
        'Skill Level 20: Bitter Dead',
        'Support: Scouring Flame',
        'Support: Runeforged Blades',
        'Skill: Verisium Manifestations',
        'Skill: Powered by Verisium',
      ]),
    )
    expect(new Set(RUNESHAPE_REWARDS.map((r) => r.id)).size).toBe(RUNESHAPE_REWARDS.length)
  })

  it('searches Instant Buyout, uncorrupted, level 20+ only for "Skill Level 20"', () => {
    const l20 = rewardQuery(RUNESHAPE_REWARDS.find((r) => r.id === 'l20-grim-pillars')!)
    expect(l20.query).toMatchObject({
      status: { option: 'securable' },
      type: 'Grim Pillars',
      filters: {
        misc_filters: { filters: { gem_level: { min: 20 }, corrupted: { option: 'false' } } },
      },
    })
    expect(l20.sort).toEqual({ price: 'asc' })
    const support = rewardQuery(RUNESHAPE_REWARDS.find((r) => r.id === 'sup-scouring-flame')!)
    expect(support.query.filters.misc_filters.filters).not.toHaveProperty('gem_level')
  })

  it('price is the cheapest Instant Buyout listing by poe.ninja value, in its own currency', () => {
    const l = (divine: number | undefined, amount: number, currency: string): Listing => ({
      id: `${amount}${currency}`,
      amount,
      currency,
      divine,
      account: 'x',
    })
    // The trade site's own sort can disagree with poe.ninja's rates: re-sorted, 3 Vaal wins.
    const listings = [
      l(0.06, 30, 'exalted'),
      l(0.054, 3, 'vaal'),
      l(0.09, 5, 'vaal'),
      l(undefined, 1, 'mystery'),
    ]
    expect(summarizeReward(listings, 587)).toEqual({
      cheapest: 0.054,
      amount: 3,
      currency: 'vaal',
      total: 587,
    })
    expect(summarizeReward([], 0)).toEqual({ total: 0 })
  })
})

// Uses the trade item list the app downloads, when it contains the Verisium gems.
describe('runeshape gems exist on the trade site', () => {
  const items = apiFixture<TradeItems>('trade-items.json')
  const gems = new Set(items.result.find((g) => g.id === 'gem')?.entries.map((e) => e.type) ?? [])
  it.skipIf(!gems.has('Grim Pillars'))('every reward gem is a trade-site gem type', () => {
    for (const r of RUNESHAPE_REWARDS) expect(gems, r.gem).toContain(r.gem)
  })
})
