<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  buildNameIndex,
  itemLabel,
  nameQuery,
  searchNames,
  type NamedItem,
} from '../../shared/query/name-search'
import { api } from '../bridge'
import { useTradeSearch } from '../composables/useTradeSearch'
import { useEconomyStore } from '../stores/economy'
import ListingsPanel from './cards/ListingsPanel.vue'

defineEmits<{ close: [] }>()
const economy = useEconomyStore()

/**
 * F3: look up a skill gem, support gem or unique on the trade site by name. poe.ninja doesn't
 * price these, so this makes one trade search (plus one fetch of the cheapest 10) per pick, never
 * while typing, which keeps well inside the trade site's limits.
 */
const find = ref('')
const input = ref<HTMLInputElement | null>(null)
const active = ref(0)
const picked = ref<NamedItem | null>(null)
/** Exact gem level to search for; '' = any level. */
const level = ref<number | ''>('')
const LEVEL_SETTLE_MS = 800
const LEVELS = Array.from({ length: 20 }, (_, i) => 20 - i)
let rerun = false
let levelTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(levelTimer))

/** Scrolling through levels shouldn't send a search per level: wait until the choice settles. */
function levelChanged(): void {
  clearTimeout(levelTimer)
  levelTimer = setTimeout(() => void run(), LEVEL_SETTLE_MS)
}
const search = useTradeSearch('trade-search-hud')

onMounted(async () => {
  await api.invoke('overlay:activate')
  await nextTick()
  input.value?.focus()
})

const index = computed(() => (economy.trade ? buildNameIndex(economy.trade.items) : []))
const matches = computed(() =>
  picked.value && find.value === itemLabel(picked.value)
    ? []
    : searchNames(index.value, find.value),
)
watch(matches, () => (active.value = 0))

function pick(item: NamedItem): void {
  picked.value = item
  find.value = itemLabel(item)
  void run()
}

async function run(): Promise<void> {
  if (!picked.value) return
  // A change while a search is running searches again once it's done, so the listings always
  // match the level shown.
  if (search.state.loading) {
    rerun = true
    return
  }
  const lvl = typeof level.value === 'number' ? level.value : undefined
  await search.runQuery(nameQuery(picked.value, { level: lvl }))
  if (rerun) {
    rerun = false
    await run()
  }
}

function onKey(e: KeyboardEvent): void {
  const n = matches.value.length
  if (e.key === 'ArrowDown' && n) {
    active.value = (active.value + 1) % n
    e.preventDefault()
  } else if (e.key === 'ArrowUp' && n) {
    active.value = (active.value - 1 + n) % n
    e.preventDefault()
  } else if (e.key === 'Enter') {
    if (n) pick(matches.value[active.value])
    else void run()
  }
}

const kindLabel = (i: NamedItem) => (i.kind === 'gem' ? 'Gem' : 'Unique')
</script>

<template>
  <div
    data-capture
    class="qt-card fixed top-16 left-1/2 max-h-[80vh] w-[30rem] -translate-x-1/2 space-y-2 overflow-y-auto p-3 text-sm"
  >
    <div class="flex items-center">
      <h2 class="font-semibold">Trade search</h2>
      <span class="ml-2 text-[11px] text-neutral-500">gems and uniques · Instant Buyout</span>
      <button
        type="button"
        class="ml-auto text-neutral-400 hover:text-white"
        aria-label="Close"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>

    <p v-if="!economy.trade" class="text-xs text-amber-300">Loading the trade site's item list…</p>
    <template v-else>
      <input
        ref="input"
        v-model="find"
        type="text"
        placeholder="Type a gem or unique name, e.g. Grim Feast, Headhunter"
        class="w-full rounded bg-neutral-800 px-2 py-1"
        aria-label="Trade search name"
        @keydown="onKey"
      />

      <ul v-if="matches.length" class="space-y-0.5" role="listbox" aria-label="Matching items">
        <li v-for="(m, i) in matches" :key="`${m.name ?? ''}|${m.type}`">
          <button
            type="button"
            role="option"
            :aria-selected="i === active"
            class="flex w-full items-baseline gap-2 rounded px-1 py-0.5 text-left"
            :class="i === active ? 'bg-neutral-700' : 'hover:bg-neutral-800'"
            @click="pick(m)"
            @mouseenter="active = i"
          >
            <span :class="m.kind === 'unique' ? 'text-orange-300' : 'text-teal-300'">
              {{ itemLabel(m) }}
            </span>
            <span v-if="m.name" class="truncate text-xs text-neutral-500">{{ m.type }}</span>
            <span class="ml-auto text-[11px] text-neutral-500">{{ kindLabel(m) }}</span>
          </button>
        </li>
      </ul>
      <p
        v-else-if="find.trim().length >= 2 && !picked"
        class="text-xs text-neutral-500"
        data-test="no-match"
      >
        No gem or unique called "{{ find.trim() }}".
      </p>
      <p v-else-if="!picked" class="text-xs text-neutral-500">
        Pick a name to see the cheapest Instant Buyout listings. Currency, omens and other items
        priced by poe.ninja are on F5.
      </p>

      <template v-if="picked && !matches.length">
        <div class="flex items-center gap-2 text-xs">
          <span :class="picked.kind === 'unique' ? 'text-orange-300' : 'text-teal-300'">
            {{ itemLabel(picked) }}
          </span>
          <span v-if="picked.name" class="text-neutral-500">{{ picked.type }}</span>
          <template v-if="picked.kind === 'gem'">
            <label class="ml-auto text-neutral-400">
              Gem level
              <select
                v-model="level"
                class="ml-1 rounded bg-neutral-800 px-1"
                aria-label="Gem level"
                @change="levelChanged"
              >
                <option value="">Any</option>
                <option v-for="l in LEVELS" :key="l" :value="l">{{ l }}</option>
              </select>
            </label>
          </template>
          <button
            type="button"
            class="rounded bg-neutral-700 px-2 py-0.5 hover:bg-neutral-600 disabled:opacity-50"
            :class="picked.kind === 'gem' ? '' : 'ml-auto'"
            :disabled="search.state.loading"
            @click="run()"
          >
            Search again
          </button>
        </div>
        <p v-if="picked.kind === 'gem'" class="text-[11px] text-neutral-500">
          Corrupted gems are left out.
        </p>
        <ListingsPanel :state="search.state" />
      </template>
    </template>
  </div>
</template>
