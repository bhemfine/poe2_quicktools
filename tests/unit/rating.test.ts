import { describe, expect, it } from 'vitest'
import { parseItem } from '../../src/shared/parser/parse'
import { gradeOf, rateItem, ruleFor } from '../../src/shared/rating'
import { seed } from '../helpers'

describe('item rating', () => {
  it('belt: key stats starred and first, tiers graded, strong verdict', () => {
    const r = rateItem(parseItem(seed('ee2-rare-belt.txt')))!
    expect(r.slot).toBe('Jewellery')
    const life = r.mods.find((m) => m.text.includes('maximum Life'))!
    expect(life).toMatchObject({ key: true, tier: 1, grade: 'great' })
    expect(life.rollPercent).toBe(46) // 161 in 150–174
    expect(r.mods.find((m) => m.text.includes('Fire Resistance'))).toMatchObject({
      key: true,
      grade: 'good',
    })
    expect(r.mods.find((m) => m.text.includes('Stun Threshold'))).toMatchObject({
      key: false,
      grade: 'low',
    })
    // Implicits are not rated; key stats come before the rest.
    expect(r.mods.some((m) => m.text.includes('Charm Slots'))).toBe(false)
    expect(r.mods.findIndex((m) => !m.key)).toBeGreaterThan(r.mods.findLastIndex((m) => m.key))
    expect(r.verdict.level).toBe('great')
  })

  it('tablet: map rewards are key stats; rolls rate mods without a tier', () => {
    const r = rateItem(parseItem(seed('ee2-tablet-legacy-precursor.txt')))!
    expect(r.slot).toBe('Tablet')
    const pack = r.mods.find((m) => m.text.includes('Pack Size'))!
    expect(pack).toMatchObject({ key: true, tier: undefined, rollPercent: 50, grade: 'good' })
    expect(r.mods.find((m) => m.text.includes('Unique Bosses'))).toMatchObject({ key: true })
    expect(r.verdict.level).toBe('great') // T1 unique-boss mod
  })

  it('jackpot lines from Settings always count as key stats', () => {
    const item = parseItem(seed('ee2-rare-belt.txt'))
    const stun = item.mods.flatMap((m) => m.lines).find((l) => l.text.includes('Stun'))!
    const r = rateItem(item, new Set([stun.text]))!
    expect(r.mods.find((m) => m.text.includes('Stun Threshold'))!.key).toBe(true)
  })

  it('waystone: prefixes/suffixes kept, dangerous mods marked, verdict from reward totals', () => {
    const r = rateItem(parseItem(seed('ee2-waystone-rare.txt')))!
    expect(r.slot).toBe('Waystone')
    expect(r.rewards.map((x) => [x.key, x.value, x.high])).toEqual([
      ['Pack Size', 34, true],
      ['Rare Monsters', 28, false],
      ['Waystone Drop Chance', 75, false],
    ])
    const crit = r.mods.find((m) => m.text.includes('Critical Hit Chance'))!
    expect(crit).toMatchObject({ danger: true, key: false, generation: 'suffix' })
    expect(r.mods.find((m) => m.text.includes('Shocked Ground'))).toMatchObject({
      danger: false,
      generation: 'prefix',
    })
    expect(r.verdict).toMatchObject({ level: 'good' })
    expect(r.verdict.text).toMatch(/high pack size.*1 dangerous mod/)

    const c = rateItem(parseItem(seed('ee2-waystone-corrupted-all-props.txt')))!
    const danger = c.mods.filter((m) => m.danger).map((m) => m.text)
    expect(danger.join(' | ')).toMatch(/Cursed/)
    expect(danger.join(' | ')).toMatch(/Flask Charges/)
    expect(danger.join(' | ')).toMatch(/Ailment Threshold/)
    expect(c.rewards.find((x) => x.key === 'Rare Monsters')).toMatchObject({
      value: 71,
      high: true,
    })
    expect(c.verdict.text).toMatch(/3 dangerous mods/)
  })

  it('a waystone reward mod is valuable; gear never gets danger marks', () => {
    const rule = ruleFor('Waystones')!
    for (const line of [
      '25% increased Quantity of Items found in this Area',
      '45% increased Pack size',
      'Area contains 2 additional packs of Undead',
      '60% increased number of Rare Monsters',
    ])
      expect(
        rule.patterns.some((p) => p.test(line)),
        line,
      ).toBe(true)
    expect(ruleFor('Boots')!.danger).toBeUndefined()
  })

  it('only waystones, tablets and gear are rated; every common slot has rules', () => {
    expect(rateItem(parseItem(seed('hand-currency-exalted.txt')))).toBeNull()
    for (const c of ['Boots', 'Gloves', 'Helmets', 'Body Armours', 'Shields', 'Foci', 'Rings']) {
      expect(ruleFor(c), c).not.toBeNull()
    }
    for (const c of ['Wands', 'Staves', 'Two Hand Maces', 'Spears', 'Bows', 'Crossbows']) {
      expect(ruleFor(c), c).not.toBeNull()
    }
    expect(ruleFor('Boots')!.patterns.some((p) => p.test('30% increased Movement Speed'))).toBe(
      true,
    )
  })

  it('grades: T1–2 great, T3–4 good, lower low; roll decides without a tier', () => {
    expect([1, 2, 3, 4, 5].map((t) => gradeOf(t, undefined))).toEqual([
      'great',
      'great',
      'good',
      'good',
      'low',
    ])
    expect([90, 50, 10].map((p) => gradeOf(undefined, p))).toEqual(['great', 'good', 'low'])
    expect(gradeOf(undefined, undefined)).toBeUndefined()
  })
})
