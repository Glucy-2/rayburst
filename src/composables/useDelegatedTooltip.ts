/**
 * @fileoverview Single delegated tooltip controller for dense list views.
 *
 * Replaces hundreds of per-row `<MTooltip>` component trees with one shared
 * manual `<NTooltip>` host and container-level pointer/focus delegation.
 */
import { onBeforeUnmount, readonly, ref } from 'vue'
import { TOOLTIP_DEFAULTS } from '@/components/common/MTooltip.vue'
import { logger } from '@shared/logger'

export type DelegatedTooltipPlacement = 'top' | 'bottom' | 'bottom-start' | 'top-start'

const FLIP_MARGIN_PX = 44

function isTriggerDisabled(el: HTMLElement): boolean {
  return (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute('aria-disabled') === 'true'
}

function resolveTrigger(target: EventTarget | null, boundary: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest('.is-scrolling')) return null
  const trigger = target.closest<HTMLElement>('[data-tooltip]')
  if (!trigger || (boundary instanceof Node && !boundary.contains(trigger)) || isTriggerDisabled(trigger)) return null
  return trigger.getAttribute('data-tooltip')?.trim() ? trigger : null
}

function computeAnchor(trigger: HTMLElement) {
  const rect = trigger.getBoundingClientRect()
  if (trigger.getAttribute('data-tooltip-placement') === 'bottom-start') {
    const vh = typeof window !== 'undefined' ? window.innerHeight : 0
    const flip = vh > 0 && vh - rect.bottom < FLIP_MARGIN_PX && rect.top > FLIP_MARGIN_PX
    return {
      x: rect.left,
      y: flip ? rect.top : rect.bottom,
      placement: (flip ? 'top-start' : 'bottom-start') as DelegatedTooltipPlacement,
    }
  }
  const flip = rect.top < FLIP_MARGIN_PX
  return {
    x: rect.left + rect.width / 2,
    y: flip ? rect.bottom : rect.top,
    placement: (flip ? 'bottom' : 'top') as DelegatedTooltipPlacement,
  }
}

export function useDelegatedTooltip(options: { delay?: number; disabled?: () => boolean } = {}) {
  const delay = options.delay ?? TOOLTIP_DEFAULTS.delay
  const tooltipShow = ref(false)
  const tooltipText = ref('')
  const tooltipX = ref(0)
  const tooltipY = ref(0)
  const tooltipPlacement = ref<DelegatedTooltipPlacement>('top')

  let activeTrigger: HTMLElement | null = null
  let showTimer: ReturnType<typeof setTimeout> | null = null
  let listening = false

  const clearTimer = () => {
    if (showTimer !== null) {
      clearTimeout(showTimer)
      showTimer = null
    }
  }

  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') hideTooltip()
  }

  function setGlobalListeners(on: boolean) {
    if (listening === on || typeof window === 'undefined') return
    listening = on
    if (on) {
      window.addEventListener('scroll', hideTooltip, { capture: true, passive: true })
      window.addEventListener('wheel', hideTooltip, { capture: true, passive: true })
      window.addEventListener('blur', hideTooltip)
      window.addEventListener('keydown', onKeydown, true)
    } else {
      window.removeEventListener('scroll', hideTooltip, true)
      window.removeEventListener('wheel', hideTooltip, { capture: true })
      window.removeEventListener('blur', hideTooltip)
      window.removeEventListener('keydown', onKeydown, true)
    }
  }

  function hideTooltip() {
    clearTimer()
    activeTrigger = null
    tooltipShow.value = false
    setGlobalListeners(false)
  }

  function scheduleShow(trigger: HTMLElement) {
    if (options.disabled?.()) return hideTooltip()
    if (trigger === activeTrigger) return
    clearTimer()
    activeTrigger = trigger
    tooltipShow.value = false
    setGlobalListeners(true)

    const openNow = () => {
      showTimer = null
      const text = trigger.getAttribute('data-tooltip')?.trim()
      if (
        options.disabled?.() ||
        activeTrigger !== trigger ||
        !trigger.isConnected ||
        isTriggerDisabled(trigger) ||
        !text
      ) {
        return hideTooltip()
      }
      const anchor = computeAnchor(trigger)
      tooltipText.value = text
      tooltipX.value = anchor.x
      tooltipY.value = anchor.y
      tooltipPlacement.value = anchor.placement
      tooltipShow.value = true
    }

    if (delay <= 0) openNow()
    else showTimer = setTimeout(openNow, delay)
  }

  onBeforeUnmount(hideTooltip)

  return {
    tooltipShow: readonly(tooltipShow),
    tooltipText: readonly(tooltipText),
    tooltipX: readonly(tooltipX),
    tooltipY: readonly(tooltipY),
    tooltipPlacement: readonly(tooltipPlacement),
    hideTooltip,
    tooltipHostHandlers: {
      pointerover(event: PointerEvent) {
        const trigger = resolveTrigger(event.target, event.currentTarget)
        if (trigger) scheduleShow(trigger)
        else if (activeTrigger) hideTooltip()
      },
      pointerout(event: PointerEvent) {
        if (!activeTrigger) return
        const related = event.relatedTarget
        if (related instanceof Node && activeTrigger.contains(related)) return
        const next = resolveTrigger(related, event.currentTarget)
        if (next) scheduleShow(next)
        else hideTooltip()
      },
      pointerdown: hideTooltip,
      focusin(event: FocusEvent) {
        const trigger = resolveTrigger(event.target, event.currentTarget)
        if (!trigger) return
        try {
          if (trigger.matches(':focus-visible')) scheduleShow(trigger)
        } catch (e) {
          logger.debug('DelegatedTooltip.focusVisible', e)
        }
      },
      focusout(event: FocusEvent) {
        if (!activeTrigger) return
        if (event.relatedTarget instanceof Node && activeTrigger.contains(event.relatedTarget)) return
        hideTooltip()
      },
    },
  }
}
