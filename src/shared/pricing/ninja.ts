import ninjaTypes from '../../../config/ninja-types.json'
import type { NinjaExchange, NinjaItemOverview } from '../schemas'
import type { CurrencyId } from '../settings'

export interface NinjaSnapshot {
  league: string
  leagueSlug: string
  fetchedAt: number
  exchange: Record<string, NinjaExchange>
  uniques: Record<string, NinjaItemOverview>
  /** type → error message for types that failed or returned no lines. */
  errors: Record<string, string>
  /** type → poe.ninja URL segment, from the type list used for this snapshot. */
  slugs?: Record<string, string>
  /** QuickTools' own samples of exchange prices, one per refresh, for the converter's day chart. */
  history?: RateSample[]
}

/** Divine value of every exchange item at one moment. */
export interface RateSample {
  t: number
  v: Record<string, number>
}

/** One point of a converter chart: how many `to` one `from` was worth at time `t`. */
export interface RatePoint {
  t: number
  rate: number
}

/** How long QuickTools keeps its own price samples (a day chart plus some slack). */
export const RATE_HISTORY_MS = 26 * 3_600_000
const DAY_MS = 86_400_000

/**
 * The sample list for a newly downloaded snapshot: the previous snapshot's samples (same league,
 * younger than RATE_HISTORY_MS) plus one for the new prices. A group that failed this time is left
 * out, because its prices would only be the old ones again.
 */
export function withRateSample(prev: NinjaSnapshot | null, snap: NinjaSnapshot): RateSample[] {
  const kept = (prev && prev.league === snap.league ? (prev.history ?? []) : []).filter(
    (s) => s.t < snap.fetchedAt && snap.fetchedAt - s.t <= RATE_HISTORY_MS,
  )
  const v: Record<string, number> = {}
  for (const [type, data] of Object.entries(snap.exchange)) {
    if (snap.errors[type]) continue
    for (const l of data.lines)
      if (l.primaryValue > 0) v[l.id] = Number(l.primaryValue.toPrecision(5))
  }
  return Object.keys(v).length ? [...kept, { t: snap.fetchedAt, v }] : kept
}

export interface PricePoint {
  name: string
  /** Value in Divine Orbs. */
  divine: number
  /** Traded volume in Divine (exchange) — confidence signal. */
  volume?: number
  listingCount?: number
  /** 7 daily % changes vs 7 days ago. */
  sparkline: Array<number | null>
  totalChange?: number
  /** Change over the last day (difference of the last two sparkline points). */
  change24h?: number
  type: string
  url: string
}

export const LOW_VOLUME_DIVINE = 1

const EXCHANGE_SLUGS = new Map(ninjaTypes.exchange.map((t) => [t.type, t.slug]))
const UNIQUE_SLUGS = new Map(ninjaTypes.uniques.map((t) => [t.type, t.slug]))

/** Lookups and conversions over one poe.ninja snapshot. All prices are in Divine. */
export class PriceIndex {
  private byName = new Map<string, PricePoint>()
  private byId = new Map<string, number>()
  private nameById = new Map<string, string>()
  private sparkById = new Map<string, Array<number | null>>()
  private uniques = new Map<string, PricePoint[]>()
  /** Exalted and Chaos per Divine (poe.ninja `core.rates`). */
  readonly rates: Record<CurrencyId, number>

  constructor(readonly snapshot: NinjaSnapshot) {
    const base = `https://poe.ninja/poe2/economy/${snapshot.leagueSlug}`
    const slug = (type: string, bundled: Map<string, string>) =>
      snapshot.slugs?.[type] ?? bundled.get(type) ?? type.toLowerCase()
    for (const [type, data] of Object.entries(snapshot.exchange)) {
      const lines = new Map(data.lines.map((l) => [l.id, l]))
      for (const item of data.items) {
        const line = lines.get(item.id)
        if (!line) continue
        const spark = line.sparkline?.data ?? []
        this.byId.set(item.id, line.primaryValue)
        this.nameById.set(item.id, item.name)
        this.sparkById.set(item.id, spark)
        this.byName.set(item.name.toLowerCase(), {
          name: item.name,
          divine: line.primaryValue,
          volume: line.volumePrimaryValue ?? undefined,
          sparkline: spark,
          totalChange: line.sparkline?.totalChange ?? undefined,
          change24h: lastChange(spark),
          type,
          url: `${base}/${slug(type, EXCHANGE_SLUGS)}/${item.detailsId}`,
        })
      }
    }
    this.byId.set('divine', 1)

    for (const [type, data] of Object.entries(snapshot.uniques)) {
      for (const line of data.lines) {
        const spark = line.sparkLine?.data ?? []
        const point: PricePoint = {
          name: line.name,
          divine: line.primaryValue,
          listingCount: line.listingCount,
          sparkline: spark,
          totalChange: line.sparkLine?.totalChange ?? undefined,
          change24h: lastChange(spark),
          type,
          url: `${base}/${slug(type, UNIQUE_SLUGS)}/${line.detailsId}`,
        }
        const key = line.name.toLowerCase()
        this.uniques.set(key, [
          ...(this.uniques.get(key) ?? []),
          { ...point, name: `${line.name}|${line.baseType ?? ''}` },
        ])
      }
    }

    const currency = snapshot.exchange['Currency']
    const vaalDiv = this.byId.get('vaal')
    this.rates = {
      divine: 1,
      exalted:
        currency?.core.rates['exalted'] ??
        (this.byId.get('exalted') ? 1 / this.byId.get('exalted')! : 0),
      chaos:
        currency?.core.rates['chaos'] ?? (this.byId.get('chaos') ? 1 / this.byId.get('chaos')! : 0),
      vaal: vaalDiv ? 1 / vaalDiv : 0,
    }
  }

  findCommodity(name: string): PricePoint | undefined {
    return this.byName.get(name.toLowerCase())
  }

  /** Unique by name; when several bases share a name, prefer the matching base. */
  findUnique(name: string, baseType?: string): PricePoint | undefined {
    const list = this.uniques.get(name.toLowerCase())
    if (!list?.length) return undefined
    const pick =
      list.find((p) => baseType && p.name.endsWith(`|${baseType}`)) ??
      // "Runemastered" and other variants sort after the plain base; take the cheapest otherwise.
      [...list].sort((a, b) => a.divine - b.divine)[0]
    return { ...pick, name }
  }

  /**
   * Every poe.ninja item whose name contains `query` (case-insensitive): names that start with it
   * first, then a word that starts with it, then anywhere; dearest first within each. Uniques
   * shared by several bases are listed once per base.
   */
  search(query: string, limit = 40): Array<PricePoint & { baseType?: string }> {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const rank = (name: string): number => {
      const n = name.toLowerCase()
      if (n.startsWith(q)) return 0
      if (n.includes(` ${q}`) || n.includes(`'${q}`)) return 1
      return n.includes(q) ? 2 : -1
    }
    const hits: Array<PricePoint & { baseType?: string; rank: number }> = []
    for (const p of this.byName.values()) {
      const r = rank(p.name)
      if (r >= 0) hits.push({ ...p, rank: r })
    }
    for (const list of this.uniques.values()) {
      for (const p of list) {
        const [name, baseType] = p.name.split('|')
        const r = rank(name)
        if (r >= 0) hits.push({ ...p, name, baseType: baseType || undefined, rank: r })
      }
    }
    return hits
      .sort((x, y) => x.rank - y.rank || y.divine - x.divine)
      .slice(0, limit)
      .map((h) => {
        const { rank, ...p } = h
        void rank
        return p
      })
  }

  /** Every priced item of one poe.ninja exchange group ("Verisium", "Expedition"…), dearest first. */
  ofType(type: string): PricePoint[] {
    return [...this.byName.values()]
      .filter((p) => p.type === type)
      .sort((a, b) => b.divine - a.divine)
  }

  /** Divine value of one unit of a trade/ninja currency id ("exalted", "alch"…). */
  divineValueOf(currencyId: string): number | undefined {
    return this.byId.get(currencyId)
  }

  /** Converts a Divine amount into one of the display currencies. */
  fromDivine(divine: number, to: CurrencyId): number {
    return divine * this.rates[to]
  }

  /** Converts any listed price (amount + trade currency id) to Divine. */
  toDivine(amount: number, currencyId: string): number | undefined {
    const v = this.divineValueOf(currencyId)
    return v === undefined ? undefined : amount * v
  }

  /** How many `to` one `from` is worth. */
  rate(from: string, to: string): number | undefined {
    const a = this.divineValueOf(from)
    const b = this.divineValueOf(to)
    return a !== undefined && b ? a / b : undefined
  }

  /**
   * Last 24 hours of `from` → `to`, from QuickTools' own samples (taken at every poe.ninja
   * refresh while it runs), oldest first and ending with the current price.
   */
  dayHistory(from: string, to: string): RatePoint[] {
    const now = this.snapshot.fetchedAt
    const value = (s: RateSample, id: string) => (id === 'divine' ? 1 : s.v[id])
    const out: RatePoint[] = []
    for (const s of this.snapshot.history ?? []) {
      if (now - s.t > DAY_MS || s.t >= now) continue
      const a = value(s, from)
      const b = value(s, to)
      if (a && b) out.push({ t: s.t, rate: a / b })
    }
    const cur = this.rate(from, to)
    if (cur !== undefined) out.push({ t: now, rate: cur })
    return out
  }

  /**
   * Last 7 days of `from` → `to`, one point a day, rebuilt from poe.ninja's sparklines (daily %
   * change of each item's Divine value; the last point is today's price). Days before the
   * league's first day are missing.
   */
  weekHistory(from: string, to: string): RatePoint[] {
    const valueAt = (id: string, i: number): number | undefined => {
      if (id === 'divine') return 1
      const spark = this.sparkById.get(id)
      const now = this.byId.get(id)
      const last = spark?.[6]
      const day = spark?.[i]
      if (!spark || spark.length !== 7 || now === undefined || last == null || day == null)
        return undefined
      return (now * (1 + day / 100)) / (1 + last / 100)
    }
    const out: RatePoint[] = []
    for (let i = 0; i < 7; i++) {
      const a = valueAt(from, i)
      const b = valueAt(to, i)
      if (a && b) out.push({ t: this.snapshot.fetchedAt - (6 - i) * DAY_MS, rate: a / b })
    }
    return out
  }

  /** An exchange item's full name by its poe.ninja id. */
  nameOf(id: string): string | undefined {
    return this.nameById.get(id) ?? (id === 'divine' ? 'Divine Orb' : undefined)
  }

  /** Everything the converter offers: each poe.ninja exchange group with its priced items. */
  currencyGroups(): Array<{ type: string; items: Array<{ id: string; name: string }> }> {
    const groups = Object.entries(this.snapshot.exchange).map(([type, data]) => ({
      type,
      items: data.items.filter((i) => this.byId.has(i.id)).map((i) => ({ id: i.id, name: i.name })),
    }))
    const main = groups.find((g) => g.type === 'Currency')
    if (main && !main.items.some((c) => c.id === 'divine'))
      main.items.unshift({ id: 'divine', name: 'Divine Orb' })
    return groups.filter((g) => g.items.length)
  }
}

function lastChange(spark: Array<number | null>): number | undefined {
  const pts = spark.filter((v): v is number => v !== null)
  if (pts.length < 2) return undefined
  return Math.round((pts[pts.length - 1] - pts[pts.length - 2]) * 100) / 100
}

/** "1.23 div", "45 ex" style formatting with sensible precision. */
export function formatAmount(n: number): string {
  if (!Number.isFinite(n)) return '?'
  const abs = Math.abs(n)
  if (abs >= 1000) return `${(n / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`
  if (abs >= 100) return n.toFixed(0)
  if (abs >= 10) return n.toFixed(1)
  if (abs >= 1) return n.toFixed(2)
  if (abs >= 0.01) return n.toFixed(3)
  return n.toPrecision(2)
}

export const CURRENCY_LABEL: Record<CurrencyId, string> = {
  divine: 'Div',
  exalted: 'Ex',
  chaos: 'Chaos',
  vaal: 'Vaal',
}
