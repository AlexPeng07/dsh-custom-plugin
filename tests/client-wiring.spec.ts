/**
 * Wiring regressions for React effect dependencies and lifecycle guards in
 * custom.tsx that cannot be exercised without mounting the whole shell.
 */
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'

async function source(): Promise<string> {
  const files = [
    '../src/client/custom.tsx',
    '../src/client/appearance/painter.ts',
    '../src/client/bg-runtime.ts',
    '../src/client/features/usage-model.ts',
    '../src/client/features/balance-model.ts',
    '../src/client/features/timeline-controller.ts',
    '../src/client/features/turn-tail-wiring.tsx',
    '../src/client/features/mermaid-controller.ts',
    '../src/client/features/mermaid-wiring.tsx',
    '../src/client/features/overlay-root.tsx',
  ]
  return (await Promise.all(files.map((file) => readFile(new URL(file, import.meta.url), 'utf8')))).join('\n')
}

describe('appearance and mermaid wiring', () => {
  it('re-runs the appearance painter when the lagoon ink switch flips and releases the boot gate', async () => {
    const text = await source()
    const match = /React\.useEffect\(\(\) => \{ if \(booted\) applyAppearance\(\) \}, \[([^\]]+)\]\)/.exec(text)
    expect(match).not.toBeNull()
    expect(match![1]).toContain('cfg.bgLagoonInk')
    expect(text).toContain('appearance.beginBootGate()')
    expect(text).toContain('appearance.releaseBootGate()')
  })

  it('guards the late engine-ready scan and the disabled/cleanup paths', async () => {
    const text = await source()
    expect(text).toContain('if (mermaidScanningActive && S.cfg.mermaid === true) void mermaidScanner.scan(S.dark)')
    expect(text).toMatch(/if \(!enabled\) \{\s*mermaid\.setScanningActive\(false\)\s*mermaid\.restore\(\)/)
    expect(text).toMatch(/stopped = true\s*mermaid\.setScanningActive\(false\)\s*observer\.disconnect\(\)/)
  })

  it('uses the exact-cost summary in both balance surfaces and the active-tier preset', async () => {
    const text = await source()
    expect(text).toContain('summarizeUsageCost(Object.entries(usageToday))')
    expect(text).toContain('summarizeUsageCost(models.map((model) => [model, day[model]] as const))')
    expect(text).not.toContain('estimateUsageCostCny')
    expect(text).toContain("activePresetForTier(cfg, 'ascii')")
  })

  it('resolves turn-tail chip data through the turn index when slot seq differs from user-message seq', async () => {
    const text = await source()
    expect(text).toContain('findTurnTailItem(state.turnsBySeq, state.turnsByTurn, seq, turnNumber)')
    expect(text).toContain('turnsByTurn: diff.byTurn')
  })
})
