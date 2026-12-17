// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { syncAntiScroll } from '../src/client/anti-scroll.ts'

describe('anti auto-scroll', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('tags existing scroll containers, observes newly mounted ones and restores them', async () => {
    const existing = document.createElement('div')
    existing.style.overflowY = 'auto'
    existing.style.scrollBehavior = 'smooth'
    document.body.appendChild(existing)

    syncAntiScroll(document, window, true)
    expect(existing.getAttribute('data-vx-anti')).toBe('smooth')
    expect(existing.style.scrollBehavior).toBe('auto')

    const late = document.createElement('div')
    late.style.overflowY = 'scroll'
    document.body.appendChild(late)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(late.getAttribute('data-vx-anti')).toBe('')
    expect(late.style.scrollBehavior).toBe('auto')

    syncAntiScroll(document, window, false)
    expect(existing.hasAttribute('data-vx-anti')).toBe(false)
    expect(existing.style.scrollBehavior).toBe('smooth')
    expect(late.hasAttribute('data-vx-anti')).toBe(false)
    expect(late.style.scrollBehavior).toBe('')
  })

  it('does not tag non-scrolling containers', () => {
    const plain = document.createElement('div')
    plain.style.overflowY = 'hidden'
    document.body.appendChild(plain)
    syncAntiScroll(document, window, true)
    expect(plain.hasAttribute('data-vx-anti')).toBe(false)
    syncAntiScroll(document, window, false)
  })
})
