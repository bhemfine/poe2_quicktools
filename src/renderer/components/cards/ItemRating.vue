<script setup lang="ts">
import { computed } from 'vue'
import type { Grade, ItemRating, RatedMod } from '../../../shared/rating'

const props = defineProps<{ rating: ItemRating }>()

const GRADE_CLASS: Record<Grade, string> = {
  great: 'bg-green-700/80 text-white',
  good: 'bg-amber-600/80 text-white',
  low: 'bg-neutral-700 text-neutral-300',
}
const VERDICT_CLASS: Record<Grade, string> = {
  great: 'border-green-500/60 bg-green-900/30 text-green-200',
  good: 'border-amber-500/60 bg-amber-900/20 text-amber-200',
  low: 'border-neutral-600 bg-neutral-800/60 text-neutral-300',
}

/** Prefixes and suffixes in their own lists; mods without that info (no advanced copy) last. */
const groups = computed(() => {
  const by = (g: RatedMod['generation']) => props.rating.mods.filter((m) => m.generation === g)
  const out: Array<{ label: string; mods: RatedMod[]; good: number }> = []
  for (const [label, g] of [
    ['Prefixes', 'prefix'],
    ['Suffixes', 'suffix'],
    ['Mods', undefined],
  ] as const) {
    const mods = by(g)
    if (mods.length) out.push({ label, mods, good: mods.filter((m) => m.key).length })
  }
  return out
})

function rowClass(m: RatedMod): string {
  if (m.key) return 'border-green-500/50 bg-green-900/25 text-green-100'
  if (m.danger) return 'border-red-500/50 bg-red-900/25 text-red-100'
  return 'border-transparent text-neutral-400'
}
</script>

<template>
  <div class="space-y-1.5 text-xs">
    <div
      class="rounded border px-2 py-1 font-semibold"
      :class="VERDICT_CLASS[rating.verdict.level]"
    >
      {{ rating.verdict.text }}
    </div>

    <div v-if="rating.rewards.length" class="flex flex-wrap gap-1" data-test="rewards">
      <span
        v-for="r in rating.rewards"
        :key="r.key"
        class="rounded px-1.5 py-0.5"
        :class="
          r.high ? 'bg-green-800/70 font-semibold text-white' : 'bg-neutral-800 text-neutral-300'
        "
        :title="r.high ? 'Strong reward' : ''"
        >{{ r.key }} +{{ r.value }}%</span
      >
    </div>

    <section v-for="g in groups" :key="g.label" class="space-y-0.5">
      <h4 class="flex items-baseline gap-1.5 text-[11px] font-semibold uppercase text-neutral-300">
        {{ g.label }}
        <span class="font-normal normal-case text-neutral-500"
          >{{ g.good ? `${g.good} valuable` : 'none valuable' }} of {{ g.mods.length }}</span
        >
      </h4>
      <ul class="space-y-0.5">
        <li
          v-for="(m, i) in g.mods"
          :key="i"
          class="flex items-start gap-1.5 rounded border px-1 py-px"
          :class="rowClass(m)"
        >
          <span
            class="w-3 shrink-0 font-bold"
            :class="m.key ? 'text-green-300' : 'text-red-300'"
            :title="m.key ? 'Valuable' : m.danger ? 'Dangerous for many builds' : ''"
            >{{ m.key ? '★' : m.danger ? '⚠' : '' }}</span
          >
          <span class="flex-1">{{ m.text }}</span>
          <span
            v-if="m.rollPercent !== undefined"
            class="shrink-0 tabular-nums text-neutral-400"
            :title="'Roll within its range'"
            >{{ m.rollPercent }}%</span
          >
          <span
            v-if="m.tier !== undefined || m.grade"
            class="w-7 shrink-0 rounded px-1 text-center text-[10px] font-bold"
            :class="m.grade ? GRADE_CLASS[m.grade] : ''"
            :title="'Tier 1 is the best roll band'"
            >{{ m.tier !== undefined ? `T${m.tier}` : '–' }}</span
          >
        </li>
      </ul>
    </section>

    <p class="text-[10px] text-neutral-500">
      <span class="text-green-300">★</span> valuable for {{ rating.slot.toLowerCase() }} ({{
        rating.keyStats
      }})<template v-if="rating.dangerNote"
        >. <span class="text-red-300">⚠</span> {{ rating.dangerNote }}</template
      >. General rules, not for your build.
    </p>
  </div>
</template>
