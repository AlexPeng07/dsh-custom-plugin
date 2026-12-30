import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BOOT_GATE_TIMEOUT_MS,
  BOOT_PENDING_CLASS,
  BOOT_REVEAL_CLASS,
  BOOT_REVEAL_MS,
  createBootGate,
} from '../src/client/appearance/boot-gate.ts'

function fakeDoc(): { doc: Document; classes: Set<string> } {
  const classes = new Set<string>()
  const doc = {
    documentElement: {
      classList: {
        add(name: string) { classes.add(name) },
        remove(name: string) { classes.delete(name) },
      },
    },
  } as unknown as Document
  return { doc, classes }
}

describe('cold-start boot gate', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('holds plugin UI pending and reveals with a short cleanup window', () => {
    const { doc, classes } = fakeDoc()
    const gate = createBootGate(doc)
    gate.begin()
    expect(classes.has(BOOT_PENDING_CLASS)).toBe(true)
    gate.release()
    expect(classes.has(BOOT_PENDING_CLASS)).toBe(false)
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(true)
    gate.release()
    act(() => { vi.advanceTimersByTime(BOOT_REVEAL_MS - 1) })
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(false)
    gate.dispose()
  })

  it('releases on the fallback timeout when appearance never applies', () => {
    const { doc, classes } = fakeDoc()
    const gate = createBootGate(doc)
    gate.begin()
    act(() => { vi.advanceTimersByTime(BOOT_GATE_TIMEOUT_MS - 1) })
    expect(classes.has(BOOT_PENDING_CLASS)).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(classes.has(BOOT_PENDING_CLASS)).toBe(false)
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(true)
    gate.dispose()
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(false)
  })

  it('clears the gate and timers on dispose', () => {
    const { doc, classes } = fakeDoc()
    const gate = createBootGate(doc)
    gate.begin()
    gate.dispose()
    expect(classes.has(BOOT_PENDING_CLASS)).toBe(false)
    expect(classes.has(BOOT_REVEAL_CLASS)).toBe(false)
    act(() => { vi.advanceTimersByTime(BOOT_GATE_TIMEOUT_MS + BOOT_REVEAL_MS) })
    expect(classes.size).toBe(0)
  })
})

function act(fn: () => void): void { fn() }
