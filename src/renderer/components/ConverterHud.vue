<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatAmount } from '../../shared/pricing/ninja'
import { ninjaGroupLabel } from '../../shared/pricing/rewards'
import { useEconomyStore } from '../stores/economy'
import { useSettingsStore } from '../stores/settings'
import CurrencyIcon from './CurrencyIcon.vue'
import RateChart from './RateChart.vue'

defineEmits<{ close: [] }>()
const economy = useEconomyStore()
const settingsStore = useSettingsStore()

const amount = ref(1)
const from = ref('divine')
const to = ref('exalted')
const dragFrom = ref<number | null>(null)

const groups = computed(() => economy.prices?.currencyGroups() ?? [])
const nameOf = (id: string) => economy.prices?.nameOf(id) ?? id
const rate = computed(() => economy.prices?.rate(from.value, to.value))
const result = computed(() => (rate.value !== undefined ? amount.value * rate.value : undefined))
const pairs = computed(() => settingsStore.settings.favouritePairs)
const saved = computed(() => pairs.value.some((p) => p.from === from.value && p.to === to.value))
const range = ref<'day' | 'week'>('day')
const history = computed(() =>
  range.value === 'day'
    ? (economy.prices?.dayHistory(from.value, to.value) ?? [])
    : (economy.prices?.weekHistory(from.value, to.value) ?? []),
)

function usePair(p: { from: string; to: string }): void {
  from.value = p.from
  to.value = p.to
}

function swap(): void {
  ;[from.value, to.value] = [to.value, from.value]
}

function pairRate(a: string, b: string): string {
  const r = economy.prices?.rate(a, b)
  return r === undefined ? '?' : formatAmount(r)
}

function savePairs(next: Array<{ from: string; to: string }>): void {
  void settingsStore.update({ favouritePairs: next })
}

function addPair(): void {
  if (saved.value) return
  savePairs([...pairs.value, { from: from.value, to: to.value }])
}

function removePair(i: number): void {
  savePairs(pairs.value.filter((_, k) => k !== i))
}

function drop(i: number): void {
  if (dragFrom.value === null || dragFrom.value === i) return
  const next = [...pairs.value]
  const [moved] = next.splice(dragFrom.value, 1)
  next.splice(i, 0, moved)
  dragFrom.value = null
  savePairs(next)
}
</script>

<template>
  <div
    data-capture
    class="qt-card fixed top-16 left-1/2 w-[26rem] -translate-x-1/2 space-y-2 p-3 text-sm"
  >
    <div class="flex items-center">
      <h2 class="font-semibold">Currency converter</h2>
      <button
        type="button"
        class="ml-auto text-neutral-400 hover:text-white"
        aria-label="Close"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>
    <p v-if="!economy.prices" class="text-xs text-amber-300">
      {{ economy.ninjaProblem ?? 'Loading poe.ninja prices…' }}
    </p>
    <template v-else>
      <!-- Saved prices still convert fine, so a warning never hides the converter. -->
      <p v-if="economy.ninjaProblem" class="text-xs text-amber-300">
        Showing saved prices from {{ economy.ninjaUpdated }}. {{ economy.ninjaProblem }}
      </p>
      <div class="flex items-center gap-1">
        <input
          v-model.number="amount"
          type="number"
          min="0"
          step="any"
          class="w-20 rounded bg-neutral-800 px-1"
          aria-label="Amount"
        />
        <select
          v-model="from"
          class="min-w-0 flex-1 rounded bg-neutral-800"
          aria-label="From currency"
        >
          <optgroup v-for="g in groups" :key="g.type" :label="ninjaGroupLabel(g.type)">
            <option v-for="c in g.items" :key="c.id" :value="c.id">{{ c.name }}</option>
          </optgroup>
        </select>
        <button type="button" class="rounded bg-neutral-700 px-1" title="Swap" @click="swap">
          ⇄
        </button>
        <select v-model="to" class="min-w-0 flex-1 rounded bg-neutral-800" aria-label="To currency">
          <optgroup v-for="g in groups" :key="g.type" :label="ninjaGroupLabel(g.type)">
            <option v-for="c in g.items" :key="c.id" :value="c.id">{{ c.name }}</option>
          </optgroup>
        </select>
      </div>
      <div class="flex items-center gap-1.5 text-lg text-amber-200 tabular-nums">
        <span class="inline-flex items-center gap-1 text-base text-neutral-300">
          {{ formatAmount(amount || 0) }} <CurrencyIcon :id="from" :size="20" />
        </span>
        = <b>{{ result !== undefined ? formatAmount(result) : '?' }}</b>
        <CurrencyIcon :id="to" :size="26" />
        <span class="text-sm text-neutral-400">{{ nameOf(to) }}</span>
      </div>
      <div class="space-y-1">
        <div class="flex gap-1 text-[11px]" role="tablist" aria-label="Chart range">
          <button
            v-for="r in ['day', 'week'] as const"
            :key="r"
            type="button"
            role="tab"
            :aria-selected="range === r"
            class="rounded px-2 py-0.5"
            :class="range === r ? 'bg-neutral-600 text-white' : 'text-neutral-400 hover:text-white'"
            @click="range = r"
          >
            {{ r === 'day' ? 'Day' : 'Week' }}
          </button>
        </div>
        <RateChart :points="history" :range="range" :unit="nameOf(to)" />
      </div>
      <div class="flex items-center text-xs">
        <span class="text-neutral-500">Favourites (drag to reorder)</span>
        <span v-if="saved" class="ml-auto text-neutral-500">★ Saved</span>
        <button v-else type="button" class="ml-auto text-sky-400 underline" @click="addPair">
          + Add this pair
        </button>
      </div>
      <ul class="space-y-0.5 text-xs">
        <li
          v-for="(p, i) in pairs"
          :key="p.from + p.to"
          draggable="true"
          class="flex cursor-move items-center gap-2 rounded px-1 hover:bg-neutral-800"
          @dragstart="dragFrom = i"
          @dragover.prevent
          @drop="drop(i)"
        >
          <button
            type="button"
            class="inline-flex flex-1 items-center gap-1 text-left tabular-nums"
            :title="`1 ${nameOf(p.from)} = ${pairRate(p.from, p.to)} ${nameOf(p.to)}`"
            @click="usePair(p)"
          >
            1 <CurrencyIcon :id="p.from" :size="16" /> = <b>{{ pairRate(p.from, p.to) }}</b>
            <CurrencyIcon :id="p.to" :size="16" />
          </button>
          <button
            type="button"
            class="text-neutral-500 hover:text-red-300"
            aria-label="Remove pair"
            @click="removePair(i)"
          >
            ✕
          </button>
        </li>
      </ul>
      <p class="text-[11px] text-neutral-500">
        poe.ninja average<span v-if="economy.ninjaUpdated"
          >, updated {{ economy.ninjaUpdated }}</span
        >
      </p>
    </template>
  </div>
</template>
