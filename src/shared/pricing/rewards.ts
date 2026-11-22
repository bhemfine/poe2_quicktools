import { INSTANT_BUYOUT, type TradeQuery } from '../query/build'
import type { Listing } from './listings'

/**
 * Verisium runeshape rewards (the "Runeshape Combinations" list), as the game words them.
 * Each one is a gem on the trade site; "Skill Level 20" rewards are searched at gem level 20+.
 */
export interface RewardDef {
  id: string
  /** Text as shown in the runeshape list. */
  label: string
  /** Gem name on the trade site. */
  gem: string
  level?: number
}

const SKILLS = [
  'Remnants of Kalguur',
  'Grim Pillars',
  'Bitter Dead',
  'Verisium Manifestations',
  'Powered by Verisium',
  'Fist Of Kalguur',
]
const SUPPORTS = ['Scouring Flame', 'Runeforged Blades']

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-')

export const RUNESHAPE_REWARDS: readonly RewardDef[] = [
  ...SKILLS.map((gem) => ({
    id: `l20-${slug(gem)}`,
    label: `Skill Level 20: ${gem}`,
    gem,
    level: 20,
  })),
  ...SUPPORTS.map((gem) => ({ id: `sup-${slug(gem)}`, label: `Support: ${gem}`, gem })),
  ...SKILLS.map((gem) => ({ id: `skill-${slug(gem)}`, label: `Skill: ${gem}`, gem })),
]

/** poe.ninja groups shown under the gem rewards (prices are instant, no trade search). */
export const NINJA_REWARD_TYPES = [
  { type: 'Verisium', label: 'Verisium' },
  { type: 'Ritual', label: 'Ritual omens' },
  { type: 'Expedition', label: 'Expedition' },
] as const

/** Instant Buyout, uncorrupted, cheapest first; level 20+ for "Skill Level 20" rewards. */
export function rewardQuery(def: RewardDef): TradeQuery {
  const misc: Record<string, unknown> = { corrupted: { option: 'false' } }
  if (def.level) misc.gem_level = { min: def.level }
  return {
    query: {
      status: { option: INSTANT_BUYOUT },
      type: def.gem,
      stats: [{ type: 'and', filters: [] }],
      filters: { misc_filters: { filters: misc } },
    },
    sort: { price: 'asc' },
  }
}

export interface RewardPrice {
  /**
   * Cheapest Instant Buyout listing, in Divine: what the reward costs to buy right now
   * (Instant Buyout listings can't be bait, they really sell).
   */
  cheapest?: number
  /** That listing's own price, as the trade site shows it. */
  amount?: number
  currency?: string
  total: number
}

/**
 * Listings fetched per reward. The trade site sorts by its own currency values, so a few are
 * fetched and the cheapest is picked with poe.ninja's rates.
 */
export const REWARD_LISTINGS = 5

export function summarizeReward(listings: Listing[], total: number): RewardPrice {
  const cheapest = listings
    .filter((l) => l.divine !== undefined)
    .sort((a, b) => a.divine! - b.divine!)[0]
  if (!cheapest) return { total }
  return {
    cheapest: cheapest.divine,
    amount: cheapest.amount,
    currency: cheapest.currency,
    total,
  }
}
