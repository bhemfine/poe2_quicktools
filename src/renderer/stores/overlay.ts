import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { Point } from '../../shared/geometry'
import type { ItemTextEvent, NoticeEvent, OverlayState } from '../../shared/ipc'
import { api } from '../bridge'

export interface CardState {
  id: number
  text: string
  anchor: Point
  pressedAt: number
  shownAt: number
}

let nextId = 1

export const useOverlayStore = defineStore('overlay', () => {
  const card = ref<CardState | null>(null)
  const converterOpen = ref(false)
  /** Verisium / Expedition reward prices (shares the converter's spot, so only one is open). */
  const rewardsOpen = ref(false)
  /** poe.ninja page of the item on the open card, for the "Open on poe.ninja" hotkey. */
  const ninjaUrl = ref<string | null>(null)
  const notice = ref<NoticeEvent | null>(null)
  const state = ref<OverlayState>({
    attached: false,
    gameActive: false,
    interactive: false,
    hasAccess: true,
  })

  function showItem(e: ItemTextEvent): void {
    // A price check needs the trade search to itself; the reward list stops its searches on close.
    rewardsOpen.value = false
    card.value = {
      id: nextId++,
      text: e.text,
      anchor: e.cursor,
      pressedAt: e.pressedAt,
      shownAt: performance.timeOrigin + performance.now(),
    }
  }

  function dismiss(): void {
    card.value = null
    converterOpen.value = false
    rewardsOpen.value = false
    ninjaUrl.value = null
  }

  function toggleConverter(): void {
    converterOpen.value = !converterOpen.value
    if (converterOpen.value) rewardsOpen.value = false
  }

  function toggleRewards(): void {
    rewardsOpen.value = !rewardsOpen.value
    if (rewardsOpen.value) converterOpen.value = false
  }

  function showNotice(n: NoticeEvent, ms = 4000): void {
    notice.value = n
    setTimeout(() => {
      if (notice.value === n) notice.value = null
    }, ms)
  }

  watch(
    () => card.value !== null || converterOpen.value || rewardsOpen.value,
    (open) => void api.invoke('overlay:set-card-open', open),
  )

  return {
    card,
    converterOpen,
    rewardsOpen,
    ninjaUrl,
    notice,
    state,
    showItem,
    dismiss,
    showNotice,
    toggleConverter,
    toggleRewards,
  }
})
