import { EventEmitter } from 'node:events'
import type { ApiError, ApiResult } from '../../shared/api-result'
import { PatchHealth, type CheckReport } from '../../shared/health'
import type { DataStatus } from '../../shared/ipc'
import { networkHint } from '../../shared/network-hint'
import { resolveLeague, type LeagueInfo } from '../../shared/league'
import { withRateSample, type NinjaSnapshot } from '../../shared/pricing/ninja'
import type { NinjaTypes } from '../../shared/remote-config'
import {
  BusyError,
  CancelledError,
  RateLimitedError,
  type LimiterStorage,
  type PolicySnapshot,
} from '../../shared/ratelimit/limiter'
import { SchemaError, type TradeFetchResult, type TradeSearchResult } from '../../shared/schemas'
import { BACKGROUND_GROUP_PREFIX } from '../../shared/ratelimit/groups'
import type { TradeData } from '../../shared/trade-data'
import type { Logger } from '../logging/logger'
import { DiskCache } from './disk-cache'
import { HttpError, type HttpClient } from './http'
import { NinjaApi } from './ninja/ninja-api'
import { InvalidLeagueError, TradeApi } from './trade/trade-api'

const TRADE_RETRY_MS = 2 * 60 * 1000
// Patch detection: GGG's trade data is re-checked in the background so new or reworded mods are
// picked up within minutes of a patch instead of after the 24 h cache expires.
const TRADE_RECHECK_MS = 3 * 60 * 60 * 1000
/** Between leagues (only Standard/Hardcore listed) the league list is checked this often. */
export const LEAGUE_WAIT_RECHECK_MS = 15 * 60 * 1000
const TRADE_STARTUP_RECHECK_AGE = 60 * 60 * 1000
const TRADE_STARTUP_RECHECK_DELAY_MS = 10_000
/** Unrecognised mods trigger a re-check, but not when the data is newer than this. */
const TRADE_UNKNOWN_MODS_RECHECK_AGE = 15 * 60 * 1000

interface DataEvents {
  status: [DataStatus]
  trade: [TradeData]
  ninja: [NinjaSnapshot]
  league: [LeagueInfo]
  ratelimit: [PolicySnapshot[]]
  /** Trade data changed while running (a patch); the message is for the user. */
  updated: [string]
  /** A new patch-health warning appeared. */
  health: [string]
}

/** Owns all network data: trade2 data, poe.ninja snapshot, league resolution, search/fetch. */
export class DataService extends EventEmitter<DataEvents> {
  private trade: TradeData | null = null
  private ninja: NinjaSnapshot | null = null
  private leagueInfo: LeagueInfo | null = null
  private status: DataStatus = { trade: 'loading', ninja: 'idle', ninjaErrors: {} }
  private ninjaTimer?: NodeJS.Timeout
  private tradeTimer?: NodeJS.Timeout
  private startupRecheck?: NodeJS.Timeout
  private leagueWaitTimer?: NodeJS.Timeout
  private ninjaLoading?: Promise<void>
  private tradeLoading?: Promise<void>
  private health = new PatchHealth()
  readonly tradeApi: TradeApi
  private ninjaApi: NinjaApi

  constructor(
    http: HttpClient,
    private cache: DiskCache,
    limiterStorage: LimiterStorage,
    private logger: Logger,
    private getSavedLeague: () => string | null,
    getNinjaTypes: () => NinjaTypes,
    private getPriceRefreshMinutes: () => number = () => 15,
  ) {
    super()
    this.tradeApi = new TradeApi(http, cache, limiterStorage, (s) => this.emit('ratelimit', s))
    this.ninjaApi = new NinjaApi(http, undefined, getNinjaTypes)
  }

  async start(): Promise<void> {
    // Any age: old prices (shown with their date) beat none when poe.ninja can't be reached.
    const cachedNinja = this.cache.getStale<NinjaSnapshot>('ninja-snapshot')
    if (cachedNinja) this.setNinja(cachedNinja.data)
    await this.loadTrade(false)
    if (Date.now() - this.tradeApi.dataFetchedAt > TRADE_STARTUP_RECHECK_AGE) {
      this.startupRecheck = setTimeout(
        () => void this.loadTrade(true, 'startup check'),
        TRADE_STARTUP_RECHECK_DELAY_MS,
      )
    }
    this.tradeTimer = setInterval(
      () => void this.loadTrade(true, 'scheduled check'),
      TRADE_RECHECK_MS,
    )
  }

  stop(): void {
    clearInterval(this.ninjaTimer)
    clearInterval(this.tradeTimer)
    clearTimeout(this.startupRecheck)
    clearInterval(this.leagueWaitTimer)
    this.leagueWaitTimer = undefined
  }

  getTrade(): TradeData | null {
    return this.trade
  }
  getNinja(): NinjaSnapshot | null {
    return this.ninja
  }
  getLeague(): LeagueInfo | null {
    return this.leagueInfo
  }
  getStatus(): DataStatus {
    return { ...this.status }
  }
  rateLimits(): PolicySnapshot[] {
    return this.tradeApi.limiter.snapshot()
  }

  /** Re-resolves the league after the saved setting changed. */
  onSavedLeagueChanged(): void {
    if (!this.trade) return
    this.applyLeague(resolveLeague(this.trade.leagues, this.getSavedLeague()))
  }

  async refresh(): Promise<void> {
    await this.loadTrade(true)
  }

  /** "Pull prices now": downloads every poe.ninja group, also those that were empty before. */
  async refreshPrices(): Promise<void> {
    this.ninjaApi.retryEmptyGroups()
    this.schedulePrices()
    await this.loadNinja()
  }

  /** (Re)starts the automatic poe.ninja updates at the interval chosen in Settings (0 = off). */
  schedulePrices(): void {
    clearInterval(this.ninjaTimer)
    this.ninjaTimer = undefined
    const minutes = this.getPriceRefreshMinutes()
    if (minutes > 0 && this.leagueInfo?.league)
      this.ninjaTimer = setInterval(() => void this.loadNinja(), minutes * 60_000)
  }

  /** The online poe.ninja type list changed: reload prices with it. */
  onNinjaTypesChanged(): void {
    if (this.leagueInfo?.league) void this.loadNinja()
  }

  /** One price check's parse/match result, for patch detection and the health warning. */
  reportCheck(report: CheckReport): void {
    this.health.record(report)
    if (report.unmatched.length) {
      this.logger.info('health', `unrecognised mod lines: ${JSON.stringify(report.unmatched)}`)
      // New or reworded mods usually mean a patch: fetch GGG's current stat list.
      if (Date.now() - this.tradeApi.dataFetchedAt > TRADE_UNKNOWN_MODS_RECHECK_AGE) {
        void this.loadTrade(true, 'unrecognised mods')
      }
    }
    this.updateHealth()
  }

  async search(query: unknown, group: string): Promise<ApiResult<TradeSearchResult>> {
    const league = this.leagueInfo?.league
    if (!league) return { ok: false, error: { kind: 'no-league', message: 'Pick a league first.' } }
    // A new price check drops queued requests of older ones (and of background work, which
    // retries later). Background searches ("bg:…") never cancel anything themselves.
    if (!group.startsWith(BACKGROUND_GROUP_PREFIX)) this.tradeApi.limiter.cancelGroup(group)
    try {
      return { ok: true, data: await this.tradeApi.search(league, query, group) }
    } catch (e) {
      if (e instanceof InvalidLeagueError) void this.loadTrade(true)
      return { ok: false, error: this.toApiError(e) }
    }
  }

  async fetch(ids: string[], queryId: string, group: string): Promise<ApiResult<TradeFetchResult>> {
    try {
      return { ok: true, data: await this.tradeApi.fetch(ids, queryId, group) }
    } catch (e) {
      return { ok: false, error: this.toApiError(e) }
    }
  }

  private loadTrade(force: boolean, recheckReason?: string): Promise<void> {
    if (!this.tradeLoading) {
      this.tradeLoading = this.doLoadTrade(force, recheckReason).finally(
        () => (this.tradeLoading = undefined),
      )
    }
    return this.tradeLoading
  }

  /** A re-check runs in the background: no "loading" state, and a failure keeps the data in use. */
  private async doLoadTrade(force: boolean, recheckReason?: string): Promise<void> {
    const background = recheckReason !== undefined && this.trade !== null
    if (!background) this.setStatus({ trade: 'loading', tradeError: undefined })
    try {
      const data = await this.tradeApi.loadData(force)
      const previous = this.trade?.version
      this.trade = data
      this.setStatus({
        trade: 'ready',
        tradeError: undefined,
        tradeFetchedAt: this.tradeApi.dataFetchedAt,
      })
      if (data.version !== previous) {
        this.logger.info(
          'data',
          `trade data version ${data.version}${recheckReason ? ` (${recheckReason})` : ''}`,
        )
        this.health.reset()
        this.updateHealth()
        this.emit('trade', data)
      }
      this.applyLeague(resolveLeague(data.leagues, this.getSavedLeague()))
    } catch (e) {
      if (background) {
        this.logger.warn(
          'data',
          `trade data re-check failed (${recheckReason}): ${errorMessage(e)}`,
        )
        return
      }
      this.logger.error('data', 'trade data load failed', e)
      this.setStatus({ trade: 'error', tradeError: errorMessage(e) })
      setTimeout(() => void this.loadTrade(false), TRADE_RETRY_MS)
    }
  }

  /**
   * Between leagues only Standard/Hardcore are listed and Standard is used meanwhile. Check the
   * (small) league list often so a new league is picked up soon after it opens.
   */
  private watchForNewLeague(waiting: boolean): void {
    if (!waiting) {
      clearInterval(this.leagueWaitTimer)
      this.leagueWaitTimer = undefined
      return
    }
    if (this.leagueWaitTimer) return
    this.leagueWaitTimer = setInterval(() => void this.checkLeagues(), LEAGUE_WAIT_RECHECK_MS)
  }

  private async checkLeagues(): Promise<void> {
    if (!this.trade) return
    try {
      const leagues = await this.tradeApi.loadLeagues()
      this.trade = { ...this.trade, leagues }
      const info = resolveLeague(leagues, this.getSavedLeague())
      if (info.candidates.length > 0) {
        this.logger.info('data', `new league listed: ${info.candidates.join(', ')}`)
        // A new league usually comes with a patch: reload all trade data with it.
        await this.loadTrade(true, 'new league')
      }
    } catch (e) {
      this.logger.warn('data', `league check failed: ${errorMessage(e)}`)
    }
  }

  private updateHealth(): void {
    const warning = this.health.warning() ?? undefined
    if (warning === this.status.health) return
    // The text carries counts and changes with every check; announce only the first one.
    if (warning && !this.status.health) {
      this.logger.warn('health', warning)
      this.emit('health', warning)
    }
    this.setStatus({ health: warning })
  }

  private applyLeague(info: LeagueInfo): void {
    const prev = this.leagueInfo?.league
    this.leagueInfo = info
    this.emit('league', info)
    this.watchForNewLeague(info.candidates.length === 0)
    if (info.league && info.league !== prev) {
      this.logger.info('data', `league: ${info.league}`)
      if (prev) this.emit('updated', `League changed: prices are now for ${info.league}.`)
      void this.loadNinja()
      this.schedulePrices()
    }
  }

  private loadNinja(): Promise<void> {
    if (this.ninjaLoading) return this.ninjaLoading
    const league = this.leagueInfo?.league
    if (!league) return Promise.resolve()
    this.setStatus({ ninja: 'loading' })
    this.ninjaLoading = (async () => {
      try {
        const snap = await this.ninjaApi.loadAll(
          league,
          this.ninja,
          this.trade?.static.result.map((g) => g.id),
        )
        const failed = Object.keys(snap.errors)
        if (failed.length) this.logger.warn('ninja', `failed types: ${JSON.stringify(snap.errors)}`)
        // Only new downloads count: when every type failed, the snapshot is just the old prices
        // again and must keep its old date (NinjaApi leaves fetchedAt alone in that case).
        const anyData = Object.keys(snap.exchange).length + Object.keys(snap.uniques).length > 0
        const fresh = anyData && snap.fetchedAt !== this.ninja?.fetchedAt
        if (fresh) {
          snap.history = withRateSample(this.ninja, snap)
          this.setNinja(snap)
          this.cache.set('ninja-snapshot', snap)
        }
        this.setStatus({
          ninja: fresh ? 'ready' : 'error',
          ninjaUpdatedAt: fresh ? snap.fetchedAt : this.status.ninjaUpdatedAt,
          ninjaErrors: snap.errors,
        })
      } catch (e) {
        this.logger.error('ninja', 'refresh failed', e)
        this.setStatus({ ninja: 'error', ninjaErrors: { all: errorMessage(e) } })
      } finally {
        this.ninjaLoading = undefined
      }
    })()
    return this.ninjaLoading
  }

  private setNinja(snap: NinjaSnapshot): void {
    this.ninja = snap
    this.status.ninjaUpdatedAt = snap.fetchedAt
    this.emit('ninja', snap)
  }

  private setStatus(patch: Partial<DataStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit('status', this.getStatus())
  }

  private toApiError(e: unknown): ApiError {
    if (e instanceof BusyError) return { kind: 'busy', message: 'Busy – try again in a moment.' }
    if (e instanceof CancelledError) return { kind: 'cancelled', message: e.message }
    if (e instanceof RateLimitedError) {
      return {
        kind: 'rate-limited',
        message:
          'Trade site limit reached (searches in your browser count too). Searching again by itself',
        until: e.until,
      }
    }
    if (e instanceof InvalidLeagueError) return { kind: 'invalid-league', message: e.message }
    if (e instanceof SchemaError) {
      this.logger.error('trade', e.message)
      this.health.recordSchemaError()
      this.updateHealth()
      return { kind: 'schema', message: 'Trade response changed format – price unavailable.' }
    }
    if (e instanceof HttpError) return { kind: 'http', message: e.message }
    this.logger.error('trade', 'request failed', e)
    return { kind: 'network', message: networkHint(errorMessage(e)) ?? errorMessage(e) }
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
