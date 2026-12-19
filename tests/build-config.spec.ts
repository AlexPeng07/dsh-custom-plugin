import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { minifyStaticCss, minifyStylesSource } from '../tsdown.config.ts'

async function source(path: string): Promise<string> {
  return readFile(new URL(path, import.meta.url), 'utf8')
}

describe('build and publish configuration', () => {
  it('minifies STATIC_CSS comments/whitespace at build time while keeping interpolation', async () => {
    const sample = '/* comment */\n.a, .b {\n  color: red;\n  padding: 12px 14px 6px;\n}\n'
    const min = minifyStaticCss(sample)
    expect(min).toBe('.a,.b{color: red;padding: 12px 14px 6px;}')
    expect(min).not.toContain('comment')

    const sourceText = await source('../src/client/styles.ts')
    const rewritten = minifyStylesSource(sourceText)
    expect(rewritten).not.toBeNull()
    expect(rewritten!.length).toBeLessThan(sourceText.length)
    expect(rewritten!).toContain('${noiseDataUrl()}')
    expect(rewritten!).not.toContain('dsh-custom-plugin static styles')
    expect(rewritten!).toContain('padding: 12px 14px 6px')
  })

  it('excludes sourcemaps from the published package and builds before publish', async () => {
    const pkg = JSON.parse(await source('../package.json')) as { files: string[]; scripts: Record<string, string> }
    expect(pkg.files).toContain('lib/*.js')
    expect(pkg.files).toContain('lib/client*.js')
    expect(pkg.files).toContain('lib/types')
    expect(pkg.files.some((entry) => entry === 'lib' || entry.includes('.map'))).toBe(false)
    const pre = pkg.scripts.prepublishOnly
    expect(pre).toContain('pnpm check:readme')
    expect(pre).toContain('pnpm typecheck')
    expect(pre).toContain('pnpm test')
    expect(pre).toContain('pnpm build')
  })

  it('keeps root deep-type facades for the shared usage/pricing/productivity modules', async () => {
    for (const name of ['usage', 'pricing', 'productivity']) {
      const facade = await source(`../src/${name}.ts`)
      expect(facade, `src/${name}.ts`).toContain(`export * from './shared/${name}.ts'`)
    }
    const smoke = await source('../scripts/smoke.mjs')
    expect(smoke).toContain('lib/types deep paths usage/pricing/productivity + package root compile under TS node10')
    expect(smoke).toContain('bundler deep imports were also unavailable in')
    expect(smoke).toContain('0.13.4 because `exports` does not expose `./lib/types/*`')
    expect(smoke).not.toContain("paths: { '@alexpeng/dsh-custom-plugin/*'")
  })

  it('appends SMOKE_ARGS to the browser launch arguments', async () => {
    const text = await source('../scripts/smoke.mjs')
    expect(text).toContain('process.env.SMOKE_ARGS')
    expect(text).toContain('...extraArgs')
  })

  it('keeps no full-store subscriptions in the always-mounted overlay components', async () => {
    const text = (await source('../src/client/custom.tsx')) + '\n'
      + (await source('../src/client/appearance/painter.ts')) + '\n'
      + (await source('../src/client/features/weather-wiring.tsx')) + '\n'
      + (await source('../src/client/bg-runtime.ts'))
    expect(text).not.toContain('const s = useS()')
    expect(text).toContain('bgFocusCache.element.isConnected')
    expect(text).toMatch(/pushBgFocus\(false\)/)
    expect(text).toMatch(/if \(disposed\) return\s*pushBgFocus\(false\)/)
    expect(text).toContain('bgFxShaderFailedStyle')
    expect(text).toContain("value === 'snow' || value === 'rain' || value === 'sakura'")
  })
})
