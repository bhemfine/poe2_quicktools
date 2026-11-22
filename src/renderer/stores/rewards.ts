import { defineStore } from 'pinia'
import { ref } from 'vue'
import { toListings } from '../../shared/pricing/listings'
import {
  REWARD_LISTINGS,
  RUNESHAPE_REWARDS,
  rewardQuery,
  summarizeReward,
  type RewardDef,
  type RewardPrice,
} from '../../shared/pricing/rewards'
import { tradeSiteUrl } from '../../shared/query/build'
import { api } from '../bridge'
import { useEconomyStore } from './economy'

/** A reward price this recent is reused instead of searching again. */
export const REWARD_FRESH_MS = 30 * 60 * 1000
const GROUP = 'rewards'

export interface RewardResult extends RewardPrice {
  at: number
  tradeUrl?: string
}

/**
 * Trade prices of the runeshape rewards. Searched one at a time (one search + one fetch each)
 * through the shared rate limiter, and kept for 30 minutes so reopening the list is instant.
 */
export const useRewardsStore = defineStore('rewards', () => {
  const economy = useEconomyStore()
  const results = ref<Record<string, RewardResult>>({})
  const errors = ref<Record<string, string>>({})
  /** Reward being searched right now. */
  const checking = ref<string | null>(null)
  /** Why the last run stopped early (rate limit, busy), for the user. */
  const stopped = ref<string | null>(null)
  let run = 0

  const isFresh = (id: string) => {
    const r = results.value[id]
    return !!r && Date.now() - r.at < REWARD_FRESH_MS
  }

  /** Searches every reward that has no fresh price; `force` searches them all again. */
  async function checkAll(force = false): Promise<void> {
    const mine = ++run
    stopped.value = null
    for (const def of RUNESHAPE_REWARDS) {
      if (mine !== run) return
      if (!force && isFresh(def.id)) continue
      checking.value = def.id
      const keepGoing = await checkOne(def)
      if (!keepGoing) break
    }
    if (mine === run) checking.value = null
  }

  /** Stops after the request in flight (the list was closed, or a price check started). */
  function stop(): void {
    run++
    checking.value = null
  }

  /** false = stop the run (rate limited or the queue is full). */
  async function checkOne(def: RewardDef): Promise<boolean> {
    const search = await api.invoke('trade:search', rewardQuery(def), GROUP)
    if (!search.ok) return failed(def, search.error)
    const league = economy.league?.league
    const tradeUrl = league ? tradeSiteUrl(league, search.data.id) : undefined
    const ids = search.data.result.slice(0, REWARD_LISTINGS)
    let listings: ReturnType<typeof toListings> = []
    if (ids.length) {
      const fetched = await api.invoke('trade:fetch', ids, search.data.id, GROUP)
      if (!fetched.ok) return failed(def, fetched.error)
      listings = toListings(fetched.data, economy.prices)
    }
    delete errors.value[def.id]
    results.value[def.id] = {
      ...summarizeReward(listings, search.data.total),
      at: Date.now(),
      tradeUrl,
    }
    return true
  }

  function failed(def: RewardDef, error: { kind: string; message: string }): boolean {
    if (error.kind === 'cancelled') return false
    errors.value[def.id] = error.message
    if (error.kind === 'rate-limited' || error.kind === 'busy') {
      stopped.value = error.message
      return false
    }
    return true
  }

  return { results, errors, checking, stopped, checkAll, stop }
})
