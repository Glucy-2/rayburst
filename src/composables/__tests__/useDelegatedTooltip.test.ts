import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { useDelegatedTooltip } from '../useDelegatedTooltip'

describe('useDelegatedTooltip', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function mountHost(disabled = () => false) {
    let state!: ReturnType<typeof useDelegatedTooltip>
    const Host = defineComponent({
      setup() {
        state = useDelegatedTooltip({ delay: 500, disabled })
        return { handlers: state.tooltipHostHandlers }
      },
      template: `
        <div class="host" v-on="handlers">
          <div class="name" data-tooltip="archive.tar.zst" data-tooltip-placement="bottom-start">
            <span class="name-inner">archive.tar.zst</span>
          </div>
          <button type="button" class="btn-pause" data-tooltip="Pause">
            <span class="icon" />
          </button>
          <button type="button" class="btn-disabled" data-tooltip="Retry" disabled />
        </div>
      `,
    })
    const wrapper = mount(Host, { attachTo: document.body })
    return { wrapper, state }
  }

  it('opens after 500 ms without resetting when moving across child nodes and closes on wheel/scroll', () => {
    const { wrapper, state } = mountHost()
    const btn = wrapper.get('.btn-pause').element as HTMLElement
    const icon = wrapper.get('.icon').element as HTMLElement
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      x: 200,
      y: 120,
      left: 200,
      top: 120,
      right: 232,
      bottom: 152,
      width: 32,
      height: 32,
      toJSON: () => ({}),
    })

    btn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(300)
    expect(state.tooltipShow.value).toBe(false)

    // Moving onto an inner child must not restart the 500 ms timer.
    btn.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: icon }))
    icon.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(200)

    expect(state.tooltipShow.value).toBe(true)
    expect(state.tooltipText.value).toBe('Pause')
    expect(state.tooltipPlacement.value).toBe('top')
    expect(state.tooltipX.value).toBe(216)
    expect(state.tooltipY.value).toBe(120)

    // Scrolling immediately dismisses the tooltip.
    window.dispatchEvent(new Event('wheel'))
    expect(state.tooltipShow.value).toBe(false)
    wrapper.unmount()
  })

  it('supports bottom-start placement with viewport-edge flip and skips disabled controls', () => {
    let blocked = false
    const { wrapper, state } = mountHost(() => blocked)
    const name = wrapper.get('.name').element as HTMLElement
    const disabledBtn = wrapper.get('.btn-disabled').element as HTMLElement

    vi.spyOn(name, 'getBoundingClientRect').mockReturnValue({
      x: 40,
      y: 850,
      left: 40,
      top: 850,
      right: 340,
      bottom: 876,
      width: 300,
      height: 26,
      toJSON: () => ({}),
    })

    name.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(500)
    expect(state.tooltipShow.value).toBe(true)
    expect(state.tooltipPlacement.value).toBe('top-start')
    expect(state.tooltipX.value).toBe(40)
    expect(state.tooltipY.value).toBe(850)

    // Disabled buttons do not open tooltips.
    disabledBtn.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    expect(state.tooltipShow.value).toBe(false)
    vi.advanceTimersByTime(500)
    expect(state.tooltipShow.value).toBe(false)

    // Suppressed while sorting/transitioning.
    blocked = true
    name.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(500)
    expect(state.tooltipShow.value).toBe(false)

    wrapper.unmount()
  })
})
