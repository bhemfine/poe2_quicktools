/**
 * The F5 price panel: poe.ninja only, so it never uses the trade site's search limits (those stay
 * free for the user's own searches in town).
 */

/** Groups listed when the search box is empty (the league rewards players ask about most). */
export const NINJA_REWARD_TYPES = [
  { type: 'Ritual', label: 'Ritual omens' },
  { type: 'Expedition', label: 'Expedition' },
  { type: 'Verisium', label: 'Verisium' },
] as const

const TYPE_LABELS: Record<string, string> = {
  Ritual: 'Omen',
  UncutGems: 'Uncut gem',
  SoulCores: 'Soul core',
  LineageSupportGems: 'Lineage gem',
  PrecursorTablets: 'Tablet',
  UniqueArmours: 'Unique armour',
  UniqueWeapons: 'Unique weapon',
  UniqueAccessories: 'Unique jewellery',
  UniqueFlasks: 'Unique flask',
  UniqueJewels: 'Unique jewel',
  UniqueCharms: 'Unique charm',
  UniqueTablets: 'Unique tablet',
  UniqueSanctumRelics: 'Unique relic',
  Essences: 'Essence',
  Runes: 'Rune',
  Fragments: 'Fragment',
  Idols: 'Idol',
}

/** A short, readable name for a poe.ninja group ("SoulCores" → "Soul core"). */
export function ninjaTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type.replace(/([a-z])([A-Z])/g, '$1 $2')
}
