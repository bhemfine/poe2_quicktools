<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatAmount, type RatePoint } from '../../shared/pricing/ninja'

const props = defineProps<{
  points: RatePoint[]
  range: 'day' | 'week'
  /** Short name of the currency the rate is in ("Exalted Orb"). */
  unit: string
}>()

const W = 392
const H = 84
const PAD = { top: 8, right: 44, bottom: 16, left: 4 }
const plotW = W - PAD.left - PAD.right
const plotH = H - PAD.top - PAD.bottom

const hover = ref<number | null>(null)

const scale = computed(() => {
  const pts = props.points
  if (pts.length < 2) return null
  const rates = pts.map((p) => p.rate)
  let lo = Math.min(...rates)
  let hi = Math.max(...rates)
  // A flat line sits in the middle instead of on an edge.
  const pad = hi > lo ? (hi - lo) * 0.1 : Math.abs(hi) * 0.01 || 1
  lo -= pad
  hi += pad
  const t0 = pts[0].t
  const t1 = pts[pts.length - 1].t
  const x = (t: number) => PAD.left + (t1 > t0 ? ((t - t0) / (t1 - t0)) * plotW : plotW)
  const y = (r: number) => PAD.top + (1 - (r - lo) / (hi - lo)) * plotH
  return { x, y, min: Math.min(...rates), max: Math.max(...rates) }
})

const path = computed(() => {
  const s = scale.value
  if (!s) return ''
  return props.points
    .map((p, i) => `${i ? 'L' : 'M'}${s.x(p.t).toFixed(1)},${s.y(p.rate).toFixed(1)}`)
    .join(' ')
})

const change = computed(() => {
  const pts = props.points
  if (pts.length < 2 || !pts[0].rate) return null
  return ((pts[pts.length - 1].rate - pts[0].rate) / pts[0].rate) * 100
})

function when(t: number): string {
  const d = new Date(t)
  if (props.range === 'week') return d.toLocaleDateString([], { weekday: 'short', day: 'numeric' })
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

const startLabel = computed(() => (props.points.length ? when(props.points[0].t) : ''))

function onMove(e: MouseEvent): void {
  const s = scale.value
  if (!s) return
  const box = (e.currentTarget as SVGElement).getBoundingClientRect()
  const mx = ((e.clientX - box.left) / box.width) * W
  let best = 0
  for (let i = 1; i < props.points.length; i++) {
    if (Math.abs(s.x(props.points[i].t) - mx) < Math.abs(s.x(props.points[best].t) - mx)) best = i
  }
  hover.value = best
}

const hovered = computed(() => (hover.value === null ? null : props.points[hover.value]))
</script>

<template>
  <div class="relative" data-test="rate-chart">
    <p v-if="!scale" class="py-3 text-center text-[11px] text-neutral-500">
      <template v-if="range === 'day'">
        No day chart yet. QuickTools saves the price at every poe.ninja update (about every 15
        minutes) while it runs, so the line fills in over the day.
      </template>
      <template v-else>
        No week chart yet: poe.ninja has under 2 days of prices for this pair (the league is new).
      </template>
    </p>
    <template v-else>
      <div class="flex items-baseline gap-2 text-[11px] text-neutral-400 tabular-nums">
        <span v-if="hovered">
          {{ when(hovered.t) }}: <b class="text-neutral-100">{{ formatAmount(hovered.rate) }}</b>
          {{ unit }}
        </span>
        <span v-else-if="change !== null">
          <span :class="change >= 0 ? 'text-emerald-300' : 'text-red-300'"
            >{{ change >= 0 ? '▲' : '▼' }} {{ Math.abs(change).toFixed(1) }}%</span
          >
          since {{ startLabel }}
        </span>
      </div>
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        class="block w-full"
        role="img"
        :aria-label="`${range === 'day' ? 'Day' : 'Week'} chart, low ${formatAmount(scale.min)}, high ${formatAmount(scale.max)} ${unit}`"
        @mousemove="onMove"
        @mouseleave="hover = null"
      >
        <!-- Recessive guides at the low and high values. -->
        <line
          v-for="v in [scale.min, scale.max]"
          :key="v"
          :x1="PAD.left"
          :x2="W - PAD.right"
          :y1="scale.y(v)"
          :y2="scale.y(v)"
          stroke="currentColor"
          class="text-neutral-700"
          stroke-dasharray="2 3"
        />
        <text
          :x="W - PAD.right + 4"
          :y="scale.y(scale.max) + 3"
          class="fill-neutral-400 text-[10px]"
        >
          {{ formatAmount(scale.max) }}
        </text>
        <text
          :x="W - PAD.right + 4"
          :y="scale.y(scale.min) + 3"
          class="fill-neutral-400 text-[10px]"
        >
          {{ formatAmount(scale.min) }}
        </text>
        <path
          :d="path"
          fill="none"
          stroke="currentColor"
          class="text-amber-300"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <circle
          :cx="scale.x(points[points.length - 1].t)"
          :cy="scale.y(points[points.length - 1].rate)"
          r="3"
          class="fill-amber-300"
        />
        <template v-if="hovered">
          <line
            :x1="scale.x(hovered.t)"
            :x2="scale.x(hovered.t)"
            :y1="PAD.top"
            :y2="H - PAD.bottom"
            stroke="currentColor"
            class="text-neutral-500"
          />
          <circle
            :cx="scale.x(hovered.t)"
            :cy="scale.y(hovered.rate)"
            r="4"
            class="fill-amber-300 stroke-neutral-900"
            stroke-width="2"
          />
        </template>
        <text :x="PAD.left" :y="H - 3" class="fill-neutral-500 text-[10px]">
          {{ startLabel }}
        </text>
        <text :x="W - PAD.right" :y="H - 3" text-anchor="end" class="fill-neutral-500 text-[10px]">
          now
        </text>
        <!-- Wide invisible hit area, so hovering anywhere in the plot works. -->
        <rect :x="0" :y="0" :width="W" :height="H" fill="transparent" />
      </svg>
    </template>
  </div>
</template>
