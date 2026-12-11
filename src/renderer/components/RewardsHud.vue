<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { formatAmount, type PricePoint } from '../../shared/pricing/ninja'
import { NINJA_REWARD_TYPES, ninjaTypeLabel } from '../../shared/pricing/rewards'
import type { CurrencyId } from '../../shared/settings'
import { api } from '../bridge'
import { useEconomyStore } from '../stores/economy'
import { useSettingsStore } from '../stores/settings'
import CurrencyIcon from './CurrencyIcon.vue'

defineEmits<{ close: [] }>()
const economy = useEconomyStore()
const settingsStore = useSettingsStore()

/**
 * F5: search any item's poe.ninja price without leaving the game. poe.ninja only, so it never
 * touches the trade site's search limits.
 */
const find = ref('')
const input = ref<HTMLInputElement | null>(null)

// Ready to type straight away: take keyboard focus from the game (Esc gives it back).
onMounted(async () => {
  await api.invoke('overlay:activate')
  await nextTick()
  input.value?.focus()
})

const query = computed(() => find.value.trim())
const results = computed(() =>
  query.value.length >= 2 ? (economy.prices?.search(query.value) ?? []) : [],
)

/** With an empty box: the most valuable Ritual omens, Expedition and Verisium items. */
const groups = computed(() =>
  NINJA_REWARD_TYPES.map((g) => ({
    ...g,
    items: economy.prices?.ofType(g.type).slice(0, 8) ?? [],
  })).filter((g) => g.items.length),
)

const age = computed(() => {
  const at = economy.prices?.snapshot.fetchedAt
  if (!at) return ''
  const min = Math.round((Date.now() - at) / 60000)
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`
})

/**
 * A Divine value in the first currency of the user's order that reads between 1 and 1,000;
 * big prices fall through to a larger currency ("3.4k Div", not "342k Ex").
 */
function lead(divine: number): { amount: string; c: CurrencyId } | null {
  const prices = economy.prices
  if (!prices) return null
  const order = settingsStore.settings.currencyOrder.filter((c) => prices.rates[c] > 0)
  if (!order.length) return null
  const amount = (x: CurrencyId) => prices.fromDivine(divine, x)
  const readable = order.filter((x) => amount(x) >= 1)
  const c =
    readable.find((x) => amount(x) < 1000) ??
    [...readable].sort((a, b) => amount(a) - amount(b))[0] ??
    order[order.length - 1]
  return { amount: formatAmount(prices.fromDivine(divine, c)), c }
}

function change(p: PricePoint): { text: string; cls: string } | null {
  const v = p.totalChange
  if (v === undefined || Math.abs(v) < 1) return null
  return {
    text: `${v > 0 ? '+' : ''}${Math.round(v)}%`,
    cls: v > 0 ? 'text-green-400' : 'text-red-400',
  }
}
</script>

<template>
  <div
    data-capture
    class="qt-card fixed top-16 left-1/2 max-h-[80vh] w-[30rem] -translate-x-1/2 space-y-3 overflow-y-auto p-3 text-sm"
  >
    <div class="flex items-center">
      <h2 class="font-semibold">poe.ninja prices</h2>
      <span class="ml-2 text-xs text-neutral-400"
        >{{ economy.league?.league }}<template v-if="age"> · updated {{ age }}</template></span
      >
      <button
        type="button"
        class="ml-auto text-neutral-400 hover:text-white"
        aria-label="Close"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>

    <input
      ref="input"
      v-model="find"
      type="search"
      placeholder="Search any item: omen, essence, rune, currency, unique…"
      aria-label="Search poe.ninja"
      class="w-full rounded bg-neutral-800 px-2 py-1 text-sm"
    />

    <p v-if="!economy.prices" class="text-xs text-amber-300">
      {{ economy.ninjaProblem ?? 'Loading poe.ninja prices…' }}
    </p>

    <template v-else-if="query.length >= 2">
      <p v-if="!results.length" class="text-xs text-neutral-500">
        Nothing on poe.ninja matches "{{ query }}".
      </p>
      <table v-else class="w-full text-xs tabular-nums" data-test="results">
        <tbody>
          <tr
            v-for="p in results"
            :key="p.url + (p.baseType ?? '')"
            class="border-t border-neutral-800"
          >
            <td class="py-0.5 pr-2">
              <a :href="p.url" target="_blank" class="text-neutral-100 hover:underline">{{
                p.name
              }}</a>
              <span v-if="p.baseType" class="text-neutral-500"> · {{ p.baseType }}</span>
            </td>
            <td class="pr-2 whitespace-nowrap text-neutral-500">{{ ninjaTypeLabel(p.type) }}</td>
            <td class="pr-2 text-right whitespace-nowrap">
              <span v-if="lead(p.divine)" class="inline-flex items-center gap-0.5 text-amber-200">
                {{ lead(p.divine)!.amount }} <CurrencyIcon :id="lead(p.divine)!.c" :size="14" />
              </span>
            </td>
            <td class="w-10 text-right" title="Change over the last 7 days">
              <span v-if="change(p)" :class="change(p)!.cls">{{ change(p)!.text }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <template v-else>
      <section v-for="g in groups" :key="g.type" class="space-y-1">
        <div class="text-xs text-neutral-400">{{ g.label }} · most valuable first</div>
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
      <p class="text-[11px] text-neutral-500">
        Type 2+ letters to search every poe.ninja item. Prices come from poe.ninja only, so this
        never uses up your trade site searches.
      </p>
    </template>
  </div>
</template>
