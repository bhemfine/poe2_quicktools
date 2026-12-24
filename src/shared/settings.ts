import { z } from 'zod'
import { DEFAULT_HOTKEYS, HOTKEY_ACTIONS, type HotkeyBindings } from './hotkeys/actions'
import { normalizeCombo } from './hotkeys/keys'

export const SETTINGS_VERSION = 2

/** Default display order (Settings → Display can reorder). */
export const CURRENCIES = ['exalted', 'chaos', 'divine', 'vaal'] as const
export type CurrencyId = (typeof CURRENCIES)[number]

/** Minutes between automatic poe.ninja updates; 0 = only at start-up and on "Pull prices now". */
export const PRICE_REFRESH_MINUTES = [15, 30, 60, 0] as const

/** Where the cheat sheet sits on screen; "left"/"right" are vertically centred. */
export const CHEAT_SHEET_POSITIONS = [
  'left',
  'right',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  /** Wherever the player dragged it (cheatSheetOffset). */
  'custom',
] as const
export type CheatSheetPosition = (typeof CHEAT_SHEET_POSITIONS)[number]

const hotkeysSchema = z
  .record(z.string(), z.string())
  .catch({})
  .transform((raw): HotkeyBindings => {
    const out = { ...DEFAULT_HOTKEYS }
    for (const action of HOTKEY_ACTIONS) {
      if (typeof raw[action] !== 'string') continue
      // '' is a deliberate "unbound"; an invalid string falls back to the default.
      out[action] = raw[action] === '' ? '' : normalizeCombo(raw[action]) || DEFAULT_HOTKEYS[action]
    }
    return out
  })

const gameBindSchema = z.object({
  combo: z.string(),
  action: z.string(),
  wasd: z.boolean().optional(),
})

const pairSchema = z.object({ from: z.string(), to: z.string() })

export const settingsSchema = z.object({
  schemaVersion: z.literal(SETTINGS_VERSION).catch(SETTINGS_VERSION),
  hotkeys: hotkeysSchema,
  /** PoE 2's "Show Advanced Item Descriptions" key, merged into the copy keystroke. */
  advancedDescriptionsKey: z.string().catch('Alt'),
  restoreClipboard: z.boolean().catch(true),
  league: z.string().nullable().catch(null),
  priceRefreshMinutes: z.literal(PRICE_REFRESH_MINUTES).catch(15),
  uiScale: z.number().min(75).max(150).catch(100),
  /** In-game hotkey cheat sheet (toggled with its own hotkey). */
  cheatSheet: z.boolean().catch(true),
  cheatSheetPosition: z.enum(CHEAT_SHEET_POSITIONS).catch('left'),
  /** Top-left corner of a dragged key list, as a share of the game window (0–1). */
  cheatSheetOffset: z
    .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
    .nullable()
    .catch(null),
  currencyOrder: z
    .array(z.enum(CURRENCIES))
    .length(4)
    .catch([...CURRENCIES]),
  priceCheck: z
    .object({
      /** Default min for a numeric filter = value minus this percent of the value. */
      minRollPercent: z.number().min(0).max(100).catch(10),
      /**
       * Search the trade site as soon as gear, a waystone or a tablet is price-checked. Off by
       * default: the game has its own item price check in town, so QuickTools rates the mods and
       * searches only on "Search trade".
       */
      autoSearch: z.boolean().catch(false),
    })
    .catch({ minRollPercent: 10, autoSearch: false }),
  favouritePairs: z.array(pairSchema).catch([
    { from: 'divine', to: 'exalted' },
    { from: 'exalted', to: 'chaos' },
  ]),
  /** Stat ids the user flagged as high-value on tablets. */
  jackpotMods: z.array(z.string()).catch([]),
  wasdMode: z.boolean().catch(false),
  customGameBinds: z.array(gameBindSchema).catch([]),
  devTools: z.boolean().catch(false),
  checkForUpdates: z.boolean().catch(true),
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingsPatch = Partial<Omit<Settings, 'schemaVersion'>>

export function defaultSettings(): Settings {
  return settingsSchema.parse({})
}

/**
 * Turns whatever is on disk (older version, partial, hand-edited, corrupt) into current settings.
 * Valid user values are kept; anything missing or invalid falls back to its default.
 */
export function migrateSettings(raw: unknown): Settings {
  const input = (
    raw && typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {}
  ) as Record<string, unknown>
  const version = typeof input.schemaVersion === 'number' ? input.schemaVersion : 0

  if (version < 1) {
    // v0 = the M1 hand-edited file: `{ "hotkeys": [{ "action": "...", "combo": "..." }] }`.
    if (Array.isArray(input.hotkeys)) {
      input.hotkeys = Object.fromEntries(
        (input.hotkeys as Array<{ action?: unknown; combo?: unknown }>)
          .filter((h) => typeof h.action === 'string' && typeof h.combo === 'string')
          .map((h) => [h.action, h.combo]),
      )
    }
  }
  if (version < 2 && input.hotkeys && typeof input.hotkeys === 'object') {
    // v2: price check moved to F2 and "hide key list" to F6. Keys the player chose are kept;
    // only the old defaults move (unless the new key is already taken by another action).
    const keys = { ...(input.hotkeys as Record<string, unknown>) }
    const taken = (combo: string) =>
      Object.values(keys).some((v) => typeof v === 'string' && normalizeCombo(v) === combo)
    const moves: Array<[string, string, string]> = [
      ['price-check', 'Ctrl + D', 'F2'],
      ['toggle-cheatsheet', 'Ctrl + Alt + H', 'F6'],
    ]
    for (const [action, from, to] of moves) {
      const cur = keys[action]
      if (typeof cur === 'string' && normalizeCombo(cur) === from && !taken(to)) keys[action] = to
    }
    input.hotkeys = keys
  }
  input.schemaVersion = SETTINGS_VERSION
  return settingsSchema.parse(input)
}

export function applySettingsPatch(current: Settings, patch: SettingsPatch): Settings {
  return migrateSettings({ ...current, ...patch })
}
