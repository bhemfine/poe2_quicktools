<script setup lang="ts">
import { computed } from 'vue'
import type { HotkeyAction } from '../../shared/hotkeys/actions'
import { displayCombo } from '../../shared/hotkeys/keys'
import type { CheatSheetPosition } from '../../shared/settings'
import { useSettingsStore } from '../stores/settings'

/**
 * In-game reminder of the current hotkeys, always click-through. When hidden, a tiny tag with the
 * "show" key stays in its place so the player can see QuickTools is still running.
 */
const props = withDefaults(defineProps<{ hidden?: boolean; scale?: number }>(), {
  hidden: false,
  scale: 100,
})
const settingsStore = useSettingsStore()

const ROWS: Array<[HotkeyAction, string]> = [
  ['price-check', 'Price check'],
  ['trade-search', 'Trade search'],
  ['converter-hud', 'Converter'],
  ['rewards-hud', 'Price search'],
  ['dismiss', 'Close'],
  ['toggle-cheatsheet', 'Hide'],
]

function keysOf(action: HotkeyAction): string[] {
  return displayCombo(settingsStore.settings.hotkeys[action] ?? '')
    .split(' + ')
    .filter(Boolean)
    .map((k) => (k === 'Escape' ? 'Esc' : k))
}

const rows = computed(() =>
  ROWS.map(([action, label]) => ({ action, label, keys: keysOf(action) })).filter(
    (r) => r.keys.length,
  ),
)
const showKeys = computed(() => keysOf('toggle-cheatsheet'))

const PLACE: Record<Exclude<CheatSheetPosition, 'custom'>, string> = {
  left: 'left-2 top-1/2 -translate-y-1/2',
  right: 'right-2 top-1/2 -translate-y-1/2',
  'top-left': 'left-2 top-24',
  'top-right': 'right-2 top-24',
  'bottom-left': 'left-2 bottom-48',
  'bottom-right': 'right-2 bottom-48',
}

const custom = computed(() => {
  const s = settingsStore.settings
  return s.cheatSheetPosition === 'custom' && s.cheatSheetOffset ? s.cheatSheetOffset : null
})
const place = computed(() =>
  custom.value
    ? ''
    : (PLACE[settingsStore.settings.cheatSheetPosition as keyof typeof PLACE] ?? PLACE.left),
)
const style = computed(() =>
  custom.value ? { left: `${custom.value.x * 100}%`, top: `${custom.value.y * 100}%` } : {},
)
</script>

<template>
  <aside
    class="pointer-events-none fixed rounded border border-amber-300/25 bg-neutral-950/70 text-[10px] text-neutral-200 shadow"
    :class="[place, props.hidden ? 'px-1 py-px opacity-70' : 'px-1 py-0.5']"
    :style="style"
    :aria-label="props.hidden ? 'QuickTools is running' : 'QuickTools hotkeys'"
  >
    <div :style="{ zoom: scale / 100 }">
      <div v-if="props.hidden" class="flex items-center gap-1 whitespace-nowrap" data-test="tag">
        <kbd
          v-for="k in showKeys"
          :key="k"
          class="rounded-sm border border-neutral-600 bg-neutral-800 px-0.5 font-mono text-[9px] leading-tight font-bold text-white"
          >{{ k }}</kbd
        >
        <span class="text-neutral-300">QuickTools</span>
      </div>
      <ul v-else class="grid grid-cols-[auto_auto] items-center gap-x-1 gap-y-px">
        <template v-for="r in rows" :key="r.action">
          <li class="flex items-center justify-end gap-px whitespace-nowrap">
            <template v-for="(k, i) in r.keys" :key="k">
              <span v-if="i" class="text-[8px] text-neutral-500">+</span>
              <kbd
                class="rounded-sm border border-neutral-600 bg-neutral-800 px-0.5 font-mono text-[9px] leading-tight font-bold text-white"
                >{{ k }}</kbd
              >
            </template>
          </li>
          <li class="leading-tight whitespace-nowrap text-neutral-100">{{ r.label }}</li>
        </template>
      </ul>
    </div>
  </aside>
</template>
