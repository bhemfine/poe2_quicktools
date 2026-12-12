import type { ParsedItem, ParsedMod } from './parser/types'

/**
 * A quick "is this worth anything?" read of a waystone, tablet or piece of gear, from the item
 * text alone (no trade search). General rules of thumb, not build-specific: each slot has a short
 * list of stats most players want (★), waystones also have mods most builds should avoid (⚠),
 * and each mod's tier (T1 = best roll band, from the advanced copy) says how good its roll is.
 * Mods are kept as prefix/suffix so the card can show which side is good.
 */

export type Grade = 'great' | 'good' | 'low'

export interface RatedMod {
  text: string
  tier?: number
  /** Where the roll sits in its range, 0–100, when the range is known. */
  rollPercent?: number
  /** One of the stats this slot is usually wanted for. */
  key: boolean
  /** Waystones: a mod many builds struggle with (e.g. less recovery, reduced max resistances). */
  danger: boolean
  generation?: 'prefix' | 'suffix'
  grade?: Grade
}

/** A reward total printed on a waystone ("Item Rarity: +17%"). */
export interface RewardStat {
  key: string
  value: number
  /** At or above the level that makes it a strong reward. */
  high: boolean
}

export interface ItemRating {
  slot: string
  /** What the key stats are for this slot, for the user. */
  keyStats: string
  mods: RatedMod[]
  /** Waystones: the reward totals from the item header. */
  rewards: RewardStat[]
  /** What the ⚠ marks mean, when the slot has dangerous mods. */
  dangerNote?: string
  verdict: { level: Grade; text: string }
}

interface SlotRule {
  slot: string
  keyStats: string
  patterns: RegExp[]
  danger?: RegExp[]
}

/**
 * Waystone reward totals and the value from which each counts as strong. Ranges follow the
 * reward prefixes in Maxroll's waystone guide (pack size 41–50%, rarity 34–49% / 101–150%, rare
 * monsters 55–65%); rules of thumb, adjust as the game changes.
 */
const WAYSTONE_REWARDS: Array<[RegExp, number]> = [
  [/^Item Quantity$/i, 20],
  [/^Item Rarity$/i, 40],
  [/^Pack Size$/i, 25],
  [/^Rare Monsters$/i, 50],
  [/^Magic Monsters$/i, 60],
  [/^Waystone Drop Chance$/i, 100],
  [/^Experience/i, 30],
  [/^Gold/i, 100],
]

const WAYSTONE_DANGER = [
  /less recovery rate/i,
  /reduced flask charges/i,
  /less cooldown recovery/i,
  /maximum player resistances|to maximum (elemental |fire |cold |lightning |chaos )?resistances?/i,
  /penetrates? .*resistances?/i,
  /players are (periodically )?cursed/i,
  /deal no damage/i,
  /marked for death/i,
  /less (maximum life|armour, evasion)/i,
  /additional projectiles/i,
  /critical hit chance/i,
  /damage as extra/i,
  /increased ailment threshold/i,
]

const LIFE_RES = [/maximum life/i, /resistances?\b/i, /maximum energy shield/i]
const DEFENCE_PCT = /increased (armour|evasion rating|energy shield)/i
const ATTACK = [
  /increased physical damage/i,
  /adds \d+ to \d+ (physical|fire|cold|lightning|chaos) damage/i,
  /increased attack speed/i,
  /critical hit chance/i,
  /critical damage bonus/i,
  /level of all (melee|projectile|attack) skills/i,
]
const CASTER = [
  /increased spell damage/i,
  /level of all (spell|fire spell|cold spell|lightning spell|chaos spell|physical spell|minion) skills/i,
  /increased cast speed/i,
  /critical hit chance for spells|increased critical hit chance/i,
  /increased (fire|cold|lightning|chaos) damage/i,
  /maximum mana/i,
]

/** Matched in order: the first rule whose classes include the item class wins. */
const RULES: Array<{ classes: RegExp; rule: SlotRule }> = [
  {
    classes: /^Waystones?$/,
    rule: {
      slot: 'Waystone',
      keyStats:
        'item quantity/rarity, pack size, extra packs, rare/magic monsters, experience, gold, waystones',
      patterns: [
        /quantity of items/i,
        /rarity of items/i,
        /pack size/i,
        /additional packs/i,
        /monster packs/i,
        /number of (magic |rare )?monsters/i,
        /increased (magic|rare) monsters/i,
        /experience gain/i,
        /gold found/i,
        /waystones? (found|drop)/i,
        /(magic|rare) chests/i,
      ],
      danger: WAYSTONE_DANGER,
    },
  },
  {
    classes: /^Tablet$/,
    rule: {
      slot: 'Tablet',
      keyStats:
        'item quantity/rarity, waystones, pack size, experience, rare/magic monsters, splinters, unique bosses',
      patterns: [
        /splinters/i,
        /unique bosses/i,
        /quantity of items/i,
        /rarity of items/i,
        /waystones?/i,
        /pack size/i,
        /experience/i,
        /(rare|magic) monsters/i,
        /additional modifier/i,
        /contain (an|two|three|four) additional/i,
      ],
    },
  },
  {
    classes: /^Boots$/,
    rule: {
      slot: 'Boots',
      keyStats: 'movement speed, life, resistances, energy shield / defences',
      patterns: [/movement speed/i, ...LIFE_RES, DEFENCE_PCT],
    },
  },
  {
    classes: /^Gloves$/,
    rule: {
      slot: 'Gloves',
      keyStats: 'life, resistances, attack speed, added damage, crit',
      patterns: [
        ...LIFE_RES,
        /increased attack speed/i,
        /adds \d+ to \d+ .*damage to attacks/i,
        /critical damage bonus/i,
        DEFENCE_PCT,
      ],
    },
  },
  {
    classes: /^Helmets$/,
    rule: {
      slot: 'Helmet',
      keyStats: 'life, resistances, energy shield / defences, skill levels',
      patterns: [...LIFE_RES, DEFENCE_PCT, /level of all/i],
    },
  },
  {
    classes: /^Body Armours$/,
    rule: {
      slot: 'Body armour',
      keyStats: 'life, resistances, % defences, spirit',
      patterns: [...LIFE_RES, DEFENCE_PCT, /to spirit/i],
    },
  },
  {
    classes: /^(Shields|Bucklers)$/,
    rule: {
      slot: 'Shield',
      keyStats: 'life, resistances, % defences, block',
      patterns: [...LIFE_RES, DEFENCE_PCT, /block chance/i],
    },
  },
  {
    classes: /^Foci$/,
    rule: {
      slot: 'Focus',
      keyStats: 'energy shield, spell skill levels, spell damage, cast speed, resistances',
      patterns: [
        /maximum energy shield/i,
        /increased energy shield/i,
        /resistances?\b/i,
        ...CASTER,
      ],
    },
  },
  {
    classes: /^(Rings|Amulets|Belts)$/,
    rule: {
      slot: 'Jewellery',
      keyStats: 'life, resistances, rarity, skill levels, attributes, spirit',
      patterns: [
        ...LIFE_RES,
        /rarity of items/i,
        /level of all/i,
        /to all attributes|to (strength|dexterity|intelligence)/i,
        /to spirit/i,
        /increased (attack|cast) speed/i,
      ],
    },
  },
  {
    classes: /^(Wands|Staves|Sceptres)$/,
    rule: {
      slot: 'Caster weapon',
      keyStats: 'spell skill levels, spell damage, cast speed, crit, elemental damage',
      patterns: CASTER,
    },
  },
  {
    classes:
      /(Maces|Axes|Swords|Spears|Bows|Crossbows|Quarterstaves|Daggers|Claws|Flails|Talismans|Traps)$/,
    rule: {
      slot: 'Weapon',
      keyStats: '% physical damage, added damage, attack speed, crit, skill levels',
      patterns: ATTACK,
    },
  },
]

/** Mods the player rolled (or added); implicits, runes and enchants are not part of the rating. */
const RATED_TYPES = new Set(['explicit', 'fractured', 'desecrated', 'crafted'])

export function ruleFor(itemClass: string): SlotRule | null {
  return RULES.find((r) => r.classes.test(itemClass))?.rule ?? null
}

/** T1–T2 great, T3–T4 good, lower is low. Without a tier, the roll position decides. */
export function gradeOf(
  tier: number | undefined,
  rollPercent: number | undefined,
): Grade | undefined {
  if (tier !== undefined) return tier <= 2 ? 'great' : tier <= 4 ? 'good' : 'low'
  if (rollPercent !== undefined)
    return rollPercent >= 80 ? 'great' : rollPercent >= 40 ? 'good' : 'low'
  return undefined
}

function rollOf(mod: ParsedMod): number | undefined {
  for (const line of mod.lines) {
    const range = line.ranges[0]
    const value = line.values[0]
    if (!range || value === undefined) continue
    const [lo, hi] = range
    if (hi === lo) return 100
    return Math.round(Math.min(100, Math.max(0, ((Math.abs(value) - lo) / (hi - lo)) * 100)))
  }
  return undefined
}

/**
 * Rates a tablet or gear item; null for anything else. `jackpotLines` (item lines matched to the
 * jackpot mods chosen in Settings) always count as key stats.
 */
export function rateItem(
  item: ParsedItem,
  jackpotLines: ReadonlySet<string> = new Set(),
): ItemRating | null {
  if (item.kind !== 'gear' && item.kind !== 'tablet' && item.kind !== 'waystone') return null
  const rule = ruleFor(item.itemClass)
  if (!rule) return null

  const mods: RatedMod[] = item.mods
    .filter((m) => RATED_TYPES.has(m.type))
    .map((m) => {
      const text = m.lines.map((l) => l.text).join(' / ')
      const rollPercent = rollOf(m)
      const key =
        m.lines.some((l) => rule.patterns.some((p) => p.test(l.text))) ||
        m.lines.some((l) => jackpotLines.has(l.text))
      const danger = !key && m.lines.some((l) => rule.danger?.some((p) => p.test(l.text)))
      return {
        text,
        tier: m.tier,
        rollPercent,
        key,
        danger,
        generation: m.generation,
        grade: gradeOf(m.tier, rollPercent),
      }
    })
    // Valuable first, then dangerous, then the better rolls.
    .sort(
      (a, b) =>
        Number(b.key) - Number(a.key) ||
        Number(b.danger) - Number(a.danger) ||
        (a.tier ?? 99) - (b.tier ?? 99),
    )

  const rewards = item.kind === 'waystone' ? waystoneRewards(item) : []
  return {
    slot: rule.slot,
    keyStats: rule.keyStats,
    mods,
    rewards,
    dangerNote: rule.danger
      ? 'hard for many builds (less recovery, max resistances, curses, crits, extra damage)'
      : undefined,
    verdict: verdictFor(item, mods, rewards),
  }
}

/** The reward totals a waystone prints in its header, in a fixed order. */
export function waystoneRewards(item: ParsedItem): RewardStat[] {
  const out: RewardStat[] = []
  for (const [pattern, high] of WAYSTONE_REWARDS) {
    const p = item.properties.find((x) => pattern.test(x.key))
    if (p?.number === undefined) continue
    out.push({ key: p.key, value: p.number, high: p.number >= high })
  }
  return out
}

function verdictFor(
  item: ParsedItem,
  mods: RatedMod[],
  rewards: RewardStat[],
): ItemRating['verdict'] {
  if (item.flags.unidentified)
    return { level: 'low', text: 'Unidentified: identify it to rate the mods.' }
  if (item.kind === 'waystone') return waystoneVerdict(mods, rewards)
  const strong = mods.filter((m) => m.key && m.grade === 'great').length
  const decent = mods.filter((m) => m.key && m.grade === 'good').length
  if (item.kind === 'tablet') {
    if (strong) return { level: 'great', text: 'Good tablet: a top-tier key mod.' }
    if (decent) return { level: 'good', text: 'Usable tablet: key mod, middling roll.' }
    return { level: 'low', text: 'Weak tablet: no key mods worth much.' }
  }
  if (item.rarity !== 'Rare' && item.rarity !== 'Magic')
    return { level: 'low', text: 'Normal item: no mods to rate.' }
  if (strong >= 3 || (strong >= 2 && decent >= 1))
    return {
      level: 'great',
      text: 'Strong: several top-tier key stats. Worth price-checking in town.',
    }
  if (strong + decent >= 2)
    return { level: 'good', text: 'Decent: some useful key stats. Could sell or use.' }
  return { level: 'low', text: 'Weak: few useful stats. Likely vendor or salvage.' }
}

function waystoneVerdict(mods: RatedMod[], rewards: RewardStat[]): ItemRating['verdict'] {
  const high = rewards.filter((r) => r.high).map((r) => r.key.toLowerCase())
  const valuable = mods.filter((m) => m.key).length
  const danger = mods.filter((m) => m.danger).length
  const warn = danger
    ? ` Watch out: ${danger} dangerous mod${danger > 1 ? 's' : ''} (⚠).`
    : ' No dangerous mods.'
  if (high.length >= 2 || (high.length >= 1 && valuable >= 1))
    return { level: 'great', text: `Good waystone: high ${high.join(', ')}.${warn}` }
  if (high.length === 1 || valuable >= 1)
    return {
      level: 'good',
      text: `OK waystone: ${high.length ? `high ${high[0]}` : 'a reward mod'}.${warn}`,
    }
  if (!mods.length) return { level: 'low', text: 'Plain waystone: no mods.' }
  return { level: 'low', text: `Plain waystone: low rewards.${warn}` }
}
