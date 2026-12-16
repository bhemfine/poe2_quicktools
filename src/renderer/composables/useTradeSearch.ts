import { onScopeDispose, reactive } from 'vue'
import type { ApiError } from '../../shared/api-result'
import { toListings, type Listing } from '../../shared/pricing/listings'
import { buildQuery, tradeSiteUrl } from '../../shared/query/build'
import type { PriceCheckModel } from '../../shared/query/model'
import { api } from '../bridge'
import { useEconomyStore } from '../stores/economy'

export interface SearchState {
  loading: boolean
  error: ApiError | null
  total: number | null
  listings: Listing[]
  tradeUrl: string | null
}

const LISTING_COUNT = 10

/** One search + one fetch of ≤10 ids per run (PLAN §2.3); stale checks are cancelled in main. */
export function useTradeSearch(checkId: string) {
  const economy = useEconomyStore()
  const state = reactive<SearchState>({
    loading: false,
    error: null,
    total: null,
    listings: [],
    tradeUrl: null,
  })

  // The trade site's limit is shared with the browser, so a search can be refused for a while.
  // The latest search then runs again by itself once the wait is over.
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let latest: unknown
  onScopeDispose(() => clearTimeout(retryTimer))

  function retryLater(query: unknown, error: ApiError): void {
    if (error.kind !== 'rate-limited' || !error.until) return
    retryTimer = setTimeout(
      () => {
        if (latest === query) void runQuery(query)
      },
      Math.max(0, error.until - Date.now()) + 1000,
    )
  }

  function run(model: PriceCheckModel): Promise<void> {
    return runQuery(buildQuery(model))
  }

  /** Same as run, for a ready-made trade search body. */
  async function runQuery(query: unknown): Promise<void> {
    clearTimeout(retryTimer)
    latest = query
    state.loading = true
    state.error = null
    try {
      const search = await api.invoke('trade:search', query, checkId)
      if (!search.ok) {
        if (search.error.kind !== 'cancelled') state.error = search.error
        retryLater(query, search.error)
        return
      }
      const league = economy.league?.league
      state.total = search.data.total
      state.tradeUrl = league ? tradeSiteUrl(league, search.data.id) : null
      state.listings = []
      const ids = search.data.result.slice(0, LISTING_COUNT)
      if (!ids.length) return
      const fetched = await api.invoke('trade:fetch', ids, search.data.id, checkId)
      if (!fetched.ok) {
        if (fetched.error.kind !== 'cancelled') state.error = fetched.error
        retryLater(query, fetched.error)
        return
      }
      state.listings = toListings(fetched.data, economy.prices)
    } finally {
      state.loading = false
    }
  }

  return { state, run, runQuery }
}
