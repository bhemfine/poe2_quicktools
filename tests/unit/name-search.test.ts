import { describe, expect, it } from 'vitest'
import { buildNameIndex, nameQuery, searchNames } from '../../src/shared/query/name-search'
import type { TradeItems } from '../../src/shared/schemas'

const items: TradeItems = {
  result: [
    {
      id: 'gem',
      label: 'Gems',
      entries: [
        { type: 'Grim Feast' },
        { type: 'Grim Pillars' },
        { type: 'Feast of Flesh' },
        { type: 'Uncut Skill Gem (Level 20)' },
      ],
    },
    {
      id: 'armour',
      label: 'Armour',
      entries: [
        { type: 'Grand Cuisses', name: 'Ab Aeterno', text: 'x', flags: { unique: true } },
        { type: 'Runemastered Grand Cuisses', name: 'Ab Aeterno', flags: { unique: true } },
        { type: 'Grand Cuisses', name: 'Ab Aeterno', flags: { unique: true } },
        { type: 'Grand Cuisses' },
      ],
    },
  ],
}

describe('trade search by name', () => {
  const index = buildNameIndex(items)

  it('lists gems and uniques (once per base), not plain bases or levelled uncut gems', () => {
    expect(index).toEqual([
      { kind: 'gem', type: 'Grim Feast' },
      { kind: 'gem', type: 'Grim Pillars' },
      { kind: 'gem', type: 'Feast of Flesh' },
      { kind: 'unique', name: 'Ab Aeterno', type: 'Grand Cuisses' },
      { kind: 'unique', name: 'Ab Aeterno', type: 'Runemastered Grand Cuisses' },
    ])
  })

  it('ranks names that start with the text first, then word starts', () => {
    expect(searchNames(index, 'feast').map((i) => i.type)).toEqual(['Feast of Flesh', 'Grim Feast'])
    expect(searchNames(index, 'ab ae')).toHaveLength(2)
    expect(searchNames(index, 'g')).toEqual([])
  })

  it('builds an Instant Buyout, cheapest-first search; gems skip corrupted and can ask for one exact level', () => {
    expect(nameQuery({ kind: 'gem', type: 'Grim Feast' }, { level: 20 })).toEqual({
      query: {
        status: { option: 'securable' },
        type: 'Grim Feast',
        stats: [],
        filters: {
          misc_filters: {
            filters: { corrupted: { option: 'false' }, gem_level: { min: 20, max: 20 } },
          },
        },
      },
      sort: { price: 'asc' },
    })
    expect(nameQuery({ kind: 'unique', name: 'Ab Aeterno', type: 'Grand Cuisses' }).query).toEqual({
      status: { option: 'securable' },
      name: 'Ab Aeterno',
      type: 'Grand Cuisses',
      stats: [],
      filters: {},
    })
  })
})
