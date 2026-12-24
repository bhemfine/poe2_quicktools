import { ninjaLeagueSlug } from '../../../shared/league'
import type { NinjaSnapshot } from '../../../shared/pricing/ninja'
import { BUNDLED_CONFIG, type NinjaTypes } from '../../../shared/remote-config'
import {
  ninjaExchangeSchema,
  ninjaIndexStateSchema,
  ninjaItemOverviewSchema,
  parseOrThrow,
  type NinjaIndexState,
} from '../../../shared/schemas'
import { HttpError, type HttpClient } from '../http'

const BASE = 'https://poe.ninja/poe2/api'
/** Gap between requests so a refresh never bursts poe.ninja. */
const STAGGER_MS = 1200

export class EmptyResultError extends Error {}

/** poe.ninja (unofficial): one request per type, staggered, validated, "200 + 0 lines" = error. */
export class NinjaApi {
  private index: NinjaIndexState | null = null
  /** "league|type" of extra groups poe.ninja had nothing for: not asked for again on every refresh. */
  private emptyExtras = new Set<string>()

  constructor(
    private http: HttpClient,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    /** The type list may be updated online (see RemoteConfigService). */
    private getTypes: () => NinjaTypes = () => BUNDLED_CONFIG.ninjaTypes,
  ) {}

  async loadIndex(): Promise<NinjaIndexState> {
    const res = await this.http.request('GET', `${BASE}/data/index-state`)
    if (res.status !== 200)
      throw new HttpError(res.status, 'index-state', `poe.ninja index-state: HTTP ${res.status}`)
    this.index = parseOrThrow(ninjaIndexStateSchema, res.body, 'poe.ninja index-state')
    return this.index
  }

  /** Ask again for the extra groups that were empty before (the player pressed "Pull prices now"). */
  retryEmptyGroups(): void {
    this.emptyExtras.clear()
  }

  /**
   * Fetches every configured type for `league`. Failed types are reported, not thrown.
   * `tradeGroups` are the trade site's currency group ids. poe.ninja uses the same names, so a
   * group that a patch adds is picked up without an app update.
   */
  async loadAll(
    league: string,
    previous?: NinjaSnapshot | null,
    tradeGroups: string[] = [],
  ): Promise<NinjaSnapshot> {
    if (!this.index) {
      try {
        await this.loadIndex()
      } catch {
        // The slug falls back to a derived value.
      }
    }
    const ninjaTypes = this.getTypes()
    const extras = tradeGroups
      .filter(
        (type) =>
          /^[A-Za-z0-9]+$/.test(type) &&
          !ninjaTypes.exchange.some((t) => t.type === type) &&
          !this.emptyExtras.has(`${league}|${type}`),
      )
      .map((type) => ({ type, slug: slugOf(type) }))
    const isExtra = (type: string) => extras.some((t) => t.type === type)
    const snap: NinjaSnapshot = {
      league,
      leagueSlug: ninjaLeagueSlug(this.index, league),
      fetchedAt: Date.now(),
      exchange: {},
      uniques: {},
      errors: {},
      slugs: Object.fromEntries(
        [...ninjaTypes.exchange, ...extras, ...ninjaTypes.uniques].map((t) => [t.type, t.slug]),
      ),
    }
    const q = (type: string) => `league=${encodeURIComponent(league)}&type=${type}`

    let fresh = 0
    let first = true
    for (const { type } of [...ninjaTypes.exchange, ...extras]) {
      if (!first) await this.sleep(STAGGER_MS)
      first = false
      try {
        const res = await this.http.request(
          'GET',
          `${BASE}/economy/exchange/current/overview?${q(type)}`,
        )
        if (res.status === 404 && isExtra(type) && !previous?.exchange[type]) {
          this.emptyExtras.add(`${league}|${type}`)
          continue
        }
        if (res.status !== 200) throw new HttpError(res.status, type, `HTTP ${res.status}`)
        const data = parseOrThrow(ninjaExchangeSchema, res.body, `poe.ninja ${type}`)
        if (!data.lines.length) {
          if (isExtra(type) && !previous?.exchange[type]) {
            // Not every trade group has poe.ninja prices (e.g. Waystones): nothing is wrong.
            this.emptyExtras.add(`${league}|${type}`)
            continue
          }
          throw new EmptyResultError(`poe.ninja ${type}: no lines (invalid type or league)`)
        }
        snap.exchange[type] = data
        fresh++
      } catch (e) {
        snap.errors[type] = errorMessage(e)
        if (previous?.league === league && previous.exchange[type])
          snap.exchange[type] = previous.exchange[type]
      }
    }
    for (const { type } of ninjaTypes.uniques) {
      await this.sleep(STAGGER_MS)
      try {
        const res = await this.http.request(
          'GET',
          `${BASE}/economy/stash/current/item/overview?${q(type)}`,
        )
        if (res.status !== 200) throw new HttpError(res.status, type, `HTTP ${res.status}`)
        const data = parseOrThrow(ninjaItemOverviewSchema, res.body, `poe.ninja ${type}`)
        if (!data.lines.length)
          throw new EmptyResultError(`poe.ninja ${type}: no lines (invalid type or league)`)
        snap.uniques[type] = data
        fresh++
      } catch (e) {
        snap.errors[type] = errorMessage(e)
        if (previous?.league === league && previous.uniques[type])
          snap.uniques[type] = previous.uniques[type]
      }
    }
    // Nothing new arrived: these are the previous prices, so they keep the previous date.
    if (!fresh && previous?.league === league) snap.fetchedAt = previous.fetchedAt
    return snap
  }
}

/** "SoulCores" → "soul-cores", the pattern of poe.ninja's own URLs. */
function slugOf(type: string): string {
  return type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
