import { describe, expect, it } from 'vitest'
import {
  PriceIndex,
  RATE_HISTORY_MS,
  withRateSample,
  type NinjaSnapshot,
} from '../../src/shared/pricing/ninja'
import type { NinjaExchange } from '../../src/shared/schemas'

const HOUR = 3_600_000
const currency = (lines: Array<[string, number, Array<number | null>?]>): NinjaExchange =>
  ({
    core: { rates: {}, primary: 'divine' },
    lines: lines.map(([id, v, data]) => ({
      id,
      primaryValue: v,
      sparkline: data ? { totalChange: data[6], data } : undefined,
    })),
    items: lines.map(([id]) => ({ id, name: id, detailsId: id })),
  }) as unknown as NinjaExchange

const snap = (
  fetchedAt: number,
  lines: Array<[string, number, Array<number | null>?]>,
  extra: Partial<NinjaSnapshot> = {},
): NinjaSnapshot => ({
  league: 'Conquerors of Wraeclast',
  leagueSlug: 'conquerors',
  fetchedAt,
  exchange: { Currency: currency(lines) },
  uniques: {},
  errors: {},
  ...extra,
})

describe('converter price history', () => {
  it('adds one sample per download, keeps a day and a bit, and restarts with a new league', () => {
    const t0 = 1_000 * HOUR
    let prev: NinjaSnapshot | null = null
    for (let h = 0; h <= 30; h++) {
      const s = snap(t0 + h * HOUR, [['exalted', 0.01 + h / 1e5]])
      s.history = withRateSample(prev, s)
      prev = s
    }
    const hist = prev!.history!
    expect(hist.at(-1)).toEqual({ t: t0 + 30 * HOUR, v: { exalted: 0.0103 } })
    expect(hist.every((s) => prev!.fetchedAt - s.t <= RATE_HISTORY_MS)).toBe(true)
    expect(hist).toHaveLength(27)

    const other = snap(t0 + 31 * HOUR, [['exalted', 0.02]], { league: 'Standard' })
    expect(withRateSample(prev, other)).toHaveLength(1)
  })

  it('takes no sample when the Currency group failed (its prices are the old ones)', () => {
    const s = snap(5 * HOUR, [['exalted', 0.01]], { errors: { Currency: 'HTTP 500' } })
    expect(withRateSample(null, s)).toEqual([])
  })

  it('samples every group, leaving out one that failed this time', () => {
    const s = snap(5 * HOUR, [['exalted', 0.01]], { errors: { Ritual: 'HTTP 500' } })
    s.exchange['Forgemarks'] = currency([['crimson-iron', 0.5]])
    s.exchange['Ritual'] = currency([['omen-of-light', 50]])
    expect(withRateSample(null, s)[0].v).toEqual({ exalted: 0.01, 'crimson-iron': 0.5 })
  })

  it('day chart: rates between any two currencies over the last 24 hours, ending now', () => {
    const now = 100 * HOUR
    const s = snap(now, [
      ['exalted', 0.0125],
      ['chaos', 0.05],
    ])
    s.history = [
      { t: now - 30 * HOUR, v: { exalted: 0.02, chaos: 0.05 } }, // older than a day: left out
      { t: now - 20 * HOUR, v: { exalted: 0.02, chaos: 0.05 } },
      { t: now - 10 * HOUR, v: { exalted: 0.0125, chaos: 0.05 } },
    ]
    const p = new PriceIndex(s)
    expect(p.dayHistory('divine', 'exalted')).toEqual([
      { t: now - 20 * HOUR, rate: 50 },
      { t: now - 10 * HOUR, rate: 80 },
      { t: now, rate: 80 },
    ])
    expect(p.dayHistory('chaos', 'exalted').map((x) => x.rate)).toEqual([2.5, 4, 4])
  })

  it('week chart: one point a day from the sparklines, skipping days before the league', () => {
    const now = 200 * 24 * HOUR
    // Exalted lost half its Divine value since yesterday: 1 Divine went from 40 to 80 Exalted.
    const s = snap(now, [
      ['exalted', 0.0125, [null, null, null, null, null, 0, -50]],
      ['chaos', 0.05, [null, null, null, null, null, 0, 0]],
    ])
    const p = new PriceIndex(s)
    const week = p.weekHistory('divine', 'exalted')
    expect(week.map((x) => x.t)).toEqual([now - 24 * HOUR, now])
    expect(week[0].rate).toBeCloseTo(40)
    expect(week[1].rate).toBeCloseTo(80)
    expect(p.weekHistory('chaos', 'exalted').map((x) => Math.round(x.rate * 10) / 10)).toEqual([
      2, 4,
    ])
  })
})
