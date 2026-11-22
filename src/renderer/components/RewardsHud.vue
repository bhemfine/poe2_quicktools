<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatAmount } from '../../shared/pricing/ninja'
import { NINJA_REWARD_TYPES, RUNESHAPE_REWARDS } from '../../shared/pricing/rewards'
import type { CurrencyId } from '../../shared/settings'
import { useEconomyStore } from '../stores/economy'
import { useRewardsStore } from '../stores/rewards'
import { useSettingsStore } from '../stores/settings'
import CurrencyIcon from './CurrencyIcon.vue'

defineEmits<{ close: [] }>()
const economy = useEconomyStore()
const settingsStore = useSettingsStore()
const rewards = useRewardsStore()

onMounted(() => void rewards.checkAll())
// Searches stop with the list, so they never hold up a price check.
onBeforeUnmount(() => rewards.stop())

/** Gem rewards, most valuable first; unpriced ones keep the game's order at the bottom. */
const gemRows = computed(() =>
  RUNESHAPE_REWARDS.map((def, i) => ({
    def,
    i,
    result: rewards.results[def.id],
    error: rewards.errors[def.id],
  })).sort((a, b) => (b.result?.cheapest ?? -1) - (a.result?.cheapest ?? -1) || a.i - b.i),
)
const bestId = computed(() => {
  const top = gemRows.value[0]
  return top?.result?.cheapest !== undefined ? top.def.id : null
})
const progress = computed(() => {
  if (!rewards.checking) return null
  const n = RUNESHAPE_REWARDS.findIndex((d) => d.id === rewards.checking) + 1
  return `Checking trade prices ${n}/${RUNESHAPE_REWARDS.length}…`
})

/** Filter for the poe.ninja lists ("annul", "saga"…). */
const find = ref('')
const ninjaGroups = computed(() =>
  NINJA_REWARD_TYPES.map((g) => {
    const all = economy.prices?.ofType(g.type) ?? []
    const q = find.value.trim().toLowerCase()
    // Typing shows every match; otherwise the 8 most valuable of each group.
    return {
      ...g,
      items: q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all.slice(0, 8),
    }
  }).filter((g) => g.items.length),
)

function cheapestTitle(r: { cheapest?: number; total: number }): string {
  const c = r.cheapest !== undefined ? lead(r.cheapest) : null
  return `${r.total} Instant Buyout listed${c ? ` · cheapest ≈ ${c.amount} ${c.c}` : ''}`
}

/** A Divine value in the first currency of the user's order that reads as 1 or more. */
function lead(divine: number): { amount: string; c: CurrencyId } | null {
  const prices = economy.prices
  if (!prices) return null
  const order = settingsStore.settings.currencyOrder.filter((c) => prices.rates[c] > 0)
  if (!order.length) return null
  const c = order.find((x) => prices.fromDivine(divine, x) >= 1) ?? order[order.length - 1]
  return { amount: formatAmount(prices.fromDivine(divine, c)), c }
}
</script>

<template>
  <div
    data-capture
    class="qt-card fixed top-16 left-1/2 max-h-[80vh] w-[30rem] -translate-x-1/2 space-y-3 overflow-y-auto p-3 text-sm"
  >
    <div class="flex items-center">
      <h2 class="font-semibold">Reward prices</h2>
      <span class="ml-2 text-xs text-neutral-400">Verisium · Ritual · Expedition</span>
      <button
        type="button"
        class="ml-auto text-neutral-400 hover:text-white"
        aria-label="Close"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>

    <section class="space-y-1">
      <div class="flex items-center text-xs">
        <span class="text-neutral-400"
          >Runeshape rewards · cheapest Instant Buyout (what you pay now)</span
        >
        <button
          type="button"
          class="ml-auto text-sky-400 underline disabled:text-neutral-600 disabled:no-underline"
          :disabled="!!rewards.checking"
          @click="rewards.checkAll(true)"
        >
          Refresh
        </button>
      </div>
      <p v-if="progress" class="text-xs text-sky-300">{{ progress }}</p>
      <p v-if="rewards.stopped" class="text-xs text-amber-300">
        Paused: {{ rewards.stopped }} Press Refresh in a moment.
      </p>
      <table class="w-full tabular-nums">
        <tbody>
          <tr
            v-for="row in gemRows"
            :key="row.def.id"
            class="border-t border-neutral-800"
            :class="row.def.id === bestId ? 'bg-amber-400/10' : ''"
          >
            <td class="py-0.5 pr-2">
              <span v-if="row.def.id === bestId" class="mr-1 text-amber-300">★ Best</span>
              {{ row.def.label }}
            </td>
            <td class="pr-1 text-right whitespace-nowrap">
              <template v-if="row.result?.cheapest !== undefined && lead(row.result.cheapest)">
                <!-- The seller's own price, as the trade site shows it; then its value converted. -->
                <span
                  v-if="row.result.amount !== undefined && row.result.currency"
                  class="inline-flex items-center gap-1 font-semibold text-white"
                  :title="cheapestTitle(row.result)"
                >
                  {{ formatAmount(row.result.amount) }}
                  <CurrencyIcon :id="row.result.currency" :size="16" />
                </span>
                <span
                  v-if="lead(row.result.cheapest)!.c !== row.result.currency"
                  class="ml-1.5 inline-flex items-center gap-0.5 text-xs text-neutral-400"
                >
                  ≈ {{ lead(row.result.cheapest)!.amount }}
                  <CurrencyIcon :id="lead(row.result.cheapest)!.c" :size="12" />
                </span>
              </template>
              <span v-else-if="row.result" class="text-neutral-500">none listed</span>
              <span v-else-if="row.error" class="text-red-300" :title="row.error">error</span>
              <span v-else-if="rewards.checking === row.def.id" class="text-sky-300">…</span>
              <span v-else class="text-neutral-600">–</span>
            </td>
            <td class="text-right">
              <a
                v-if="row.result?.tradeUrl"
                :href="row.result.tradeUrl"
                target="_blank"
                class="text-xs text-sky-400 underline"
                :title="`${row.result.total} Instant Buyout listed`"
                >trade</a
              >
            </td>
          </tr>
        </tbody>
      </table>
      <p class="text-[11px] text-neutral-500">
        Verisium Pile is plain Verisium (see below). Prices are kept for 30 minutes.
      </p>
    </section>

    <input
      v-model="find"
      type="search"
      placeholder="Find an omen, alloy, flux…"
      aria-label="Find a reward"
      class="w-full rounded bg-neutral-800 px-2 py-0.5 text-xs"
    />
    <p v-if="find.trim() && !ninjaGroups.length" class="text-xs text-neutral-500">
      Nothing on poe.ninja matches "{{ find.trim() }}".
    </p>

    <section v-for="g in ninjaGroups" :key="g.type" class="space-y-1">
      <div class="text-xs text-neutral-400">{{ g.label }} · poe.ninja, most valuable first</div>
      <ul class="grid grid-cols-2 gap-x-4 text-xs tabular-nums">
        <li v-for="p in g.items" :key="p.name" class="flex items-center gap-1">
          <a :href="p.url" target="_blank" class="truncate hover:underline">{{ p.name }}</a>
          <span
            v-if="lead(p.divine)"
            class="ml-auto inline-flex items-center gap-0.5 text-amber-200"
          >
            {{ lead(p.divine)!.amount }} <CurrencyIcon :id="lead(p.divine)!.c" :size="14" />
          </span>
        </li>
      </ul>
    </section>
    <p v-if="!economy.prices" class="text-xs text-amber-300">
      {{ economy.ninjaProblem ?? 'Loading poe.ninja prices…' }}
    </p>
  </div>
</template>
