import type { TradeItems } from '../schemas'
import { INSTANT_BUYOUT } from './build'

/** Something the trade site can be searched for by name: a skill/support gem or a unique. */
export interface NamedItem {
  kind: 'gem' | 'unique'
  /** Unique name ("Ab Aeterno"); gems have none. */
  name?: string
  /** Base type: the gem itself ("Grim Feast") or the unique's base ("Grand Cuisses"). */
  type: string
}

/** Every gem and unique in the trade site's item list, uniques once per base. */
export function buildNameIndex(items: TradeItems): NamedItem[] {
  const out: NamedItem[] = []
  const seen = new Set<string>()
  for (const cat of items.result) {
    for (const e of cat.entries) {
      let item: NamedItem | null = null
      if (e.flags?.unique && e.name) item = { kind: 'unique', name: e.name, type: e.type }
      // "Uncut Spirit Gem (Level 10)" and the like are bought on the currency exchange.
      else if (cat.id === 'gem' && !/\(Level \d+\)/.test(e.type))
        item = { kind: 'gem', type: e.type }
      if (!item) continue
      const key = `${item.name ?? ''}|${item.type}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(item)
    }
  }
  return out
}

/** The name the list shows and matches against. */
export const itemLabel = (i: NamedItem): string => i.name ?? i.type

/**
 * Items whose name contains `query` (case-insensitive): names that start with it first, then a
 * word that starts with it, then anywhere; shorter names first within each.
 */
export function searchNames(index: NamedItem[], query: string, limit = 12): NamedItem[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const rank = (label: string): number => {
    const n = label.toLowerCase()
    if (n.startsWith(q)) return 0
    if (n.includes(` ${q}`) || n.includes(`'${q}`)) return 1
    return n.includes(q) ? 2 : -1
  }
  return index
    .map((i) => ({ i, r: rank(itemLabel(i)) }))
    .filter((x) => x.r >= 0)
    .sort(
      (a, b) =>
        a.r - b.r ||
        itemLabel(a.i).length - itemLabel(b.i).length ||
        itemLabel(a.i).localeCompare(itemLabel(b.i)),
    )
    .slice(0, limit)
    .map((x) => x.i)
}

/**
 * Trade search body for one item: Instant Buyout only, cheapest first. Gems leave out corrupted
 * ones (they can't be levelled or changed) and can ask for a minimum gem level.
 */
export function nameQuery(item: NamedItem, opts: { minLevel?: number } = {}) {
  const filters: Record<string, { filters: Record<string, unknown> }> = {}
  if (item.kind === 'gem') {
    const misc: Record<string, unknown> = { corrupted: { option: 'false' } }
    if (opts.minLevel && opts.minLevel > 1) misc.gem_level = { min: opts.minLevel }
    filters.misc_filters = { filters: misc }
  }
  return {
    query: {
      status: { option: INSTANT_BUYOUT },
      ...(item.name ? { name: item.name } : {}),
      type: item.type,
      stats: [],
      filters,
    },
    sort: { price: 'asc' as const },
  }
}
