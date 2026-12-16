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
  /** F3: trade site search by name (same spot again). */
  const tradeOpen = ref(false)
  /** poe.ninja page of the item on the open card, for the "Open on poe.ninja" hotkey. */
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
    tradeOpen.value = false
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
    tradeOpen.value = false
  }

  function toggleConverter(): void {
    converterOpen.value = !converterOpen.value
    if (converterOpen.value) rewardsOpen.value = tradeOpen.value = false
  }

  function toggleRewards(): void {
    rewardsOpen.value = !rewardsOpen.value
    if (rewardsOpen.value) converterOpen.value = tradeOpen.value = false
  }

  function toggleTrade(): void {
    tradeOpen.value = !tradeOpen.value
    if (tradeOpen.value) converterOpen.value = rewardsOpen.value = false
  }

  let noticeUntil = 0
  let noticeSeq = 0
  /**
   * Shows a short message for `ms` (2.5 s by default). Without a game window nobody sees it, so it
   * is dropped; a hidden overlay doesn't redraw, so a message must never outlive its time there.
   */
  function showNotice(n: NoticeEvent, ms = 2500): void {
    if (!state.value.attached) return
    notice.value = n
    noticeUntil = Date.now() + ms
    // A counter, not the object: Vue hands back a proxy, so `notice.value === n` is never true.
    const seq = ++noticeSeq
    setTimeout(() => {
      if (seq === noticeSeq) notice.value = null
    }, ms)
  }

  // The overlay was hidden (game closed, alt-tab): clear a message whose time is up.
  watch(
    () => [state.value.attached, state.value.gameActive],
    () => {
      if (notice.value && Date.now() >= noticeUntil) notice.value = null
    },
  )

  watch(
    () => card.value !== null || converterOpen.value || rewardsOpen.value || tradeOpen.value,
    (open) => void api.invoke('overlay:set-card-open', open),
  )

  return {
    card,
    converterOpen,
    rewardsOpen,
    tradeOpen,
    notice,
    state,
    showItem,
    dismiss,
    showNotice,
    toggleConverter,
    toggleRewards,
    toggleTrade,
  }
})
