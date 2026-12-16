// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { defaultSettings, type SettingsPatch } from '../../src/shared/settings'

const updates: SettingsPatch[] = []
;(globalThis as unknown as { window: { quicktools: unknown } }).window.quicktools = {
  invoke: async (channel: string, patch?: SettingsPatch) => {
    if (channel !== 'settings:update' || !patch) return undefined
    updates.push(patch)
    return { ...defaultSettings(), ...patch }
  },
  on: () => () => {},
}
const { useSettingsStore } = await import('../../src/renderer/stores/settings')
const CheatSheet = (await import('../../src/renderer/components/CheatSheet.vue')).default

describe('hotkey cheat sheet', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('lists the current bindings as keycaps, compact and click-through', () => {
    const w = mount(CheatSheet)
    const text = w.text()
    for (const label of ['Price check', 'Converter', 'Price search', 'Close', 'Hide'])
      expect(text).toContain(label)
    expect(text).not.toContain('Mouse mode')
    expect(text).not.toContain('poe.ninja')
    expect(text).not.toContain('Save last item text')
    expect(w.findAll('kbd').map((k) => k.text())).toEqual(['F2', 'F3', 'F4', 'F5', 'Esc', 'F6'])
    expect(w.find('aside').classes()).toContain('pointer-events-none')
  })

  it('follows rebinds, drops unbound actions and moves to the chosen side', () => {
    const settings = useSettingsStore()
    settings.settings = {
      ...settings.settings,
      hotkeys: { ...settings.settings.hotkeys, 'price-check': 'Ctrl + D', 'rewards-hud': '' },
      cheatSheetPosition: 'top-right',
    }
    const w = mount(CheatSheet)
    expect(w.text()).not.toContain('Price search')
    expect(w.findAll('li')[0].text()).toBe('Ctrl+D')
    expect(w.find('aside').classes()).toContain('right-2')
  })

  it('when hidden, leaves a small tag with the show key in the same place', () => {
    const settings = useSettingsStore()
    settings.settings = {
      ...settings.settings,
      cheatSheetPosition: 'custom',
      cheatSheetOffset: { x: 0, y: 0.5 },
    }
    const w = mount(CheatSheet, { props: { hidden: true } })
    expect(w.find('[data-test="tag"]').text()).toBe('F6QuickTools')
    expect(w.findAll('li')).toHaveLength(0)
    expect(w.find('aside').attributes('style')).toContain('top: 50%')
    expect(w.find('aside').classes()).toContain('pointer-events-none')
  })
})
