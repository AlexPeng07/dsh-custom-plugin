import { afterEach, describe, expect, it, vi } from 'vitest'

interface MockMountRecord {
  parent: FakeWrapper
  disposed: boolean
  uniforms: unknown[]
  speeds: number[]
}

const mounts: MockMountRecord[] = []
let failNext = false

class FakeWrapper {
  readonly style: Record<string, string> = {}
  removed = false
  src = ''
  complete = true
  readonly host: FakeHost
  constructor(host: FakeHost) { this.host = host }
  remove(): void {
    this.removed = true
    const index = this.host.children.indexOf(this)
    if (index >= 0) this.host.children.splice(index, 1)
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

class FakeHost {
  readonly children: FakeWrapper[] = []
  readonly style = { getPropertyValue: (name: string): string => (name === '--vx-bg-tint' ? '#f8f9fb' : '') }
  readonly clientWidth = 1280
  readonly clientHeight = 800
  getAttribute(): string | null { return null }
  appendChild(node: FakeWrapper): FakeWrapper { this.children.push(node); return node }
}

class MockShaderMount {
  readonly canvasElement = {
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  private readonly record: MockMountRecord
  constructor(parent: FakeWrapper) {
    if (failNext) {
      failNext = false
      throw new Error('shader compile failed')
    }
    this.record = { parent, disposed: false, uniforms: [], speeds: [] }
    mounts.push(this.record)
  }
  setSpeed(speed: number): void { this.record.speeds.push(speed) }
  setUniforms(uniforms: unknown): void { this.record.uniforms.push(uniforms) }
  dispose(): void { this.record.disposed = true }
}

vi.mock('@paper-design/shaders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@paper-design/shaders')>()
  return { ...actual, ShaderMount: MockShaderMount }
})

const { createShaderBackdrop } = await import('../src/client/bg-shader.ts')

const previousWindow = (globalThis as { window?: unknown }).window

afterEach(() => {
  vi.restoreAllMocks()
  ;(globalThis as { window?: unknown }).window = previousWindow
  mounts.length = 0
  failNext = false
})

function setup() {
  const matchMedia = vi.fn(() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  ;(globalThis as unknown as { window: unknown }).window = { matchMedia, devicePixelRatio: 1 }
  const host = new FakeHost()
  const images: FakeWrapper[] = []
  const doc = {
    createElement: (tag: string) => {
      const node = new FakeWrapper(host)
      if (tag === 'img') images.push(node)
      return node
    },
  }
  return { host, doc, matchMedia, images }
}

describe('shader mount lifecycle', () => {
  it('keeps the old mount and wrapper alive when a style switch fails to build', () => {
    const { host, doc, matchMedia } = setup()
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })!
    expect(backdrop).not.toBeNull()
    expect(mounts).toHaveLength(1)
    const oldMount = mounts[0]
    const oldWrapper = oldMount.parent

    failNext = true
    expect(backdrop.setStyle('smoke')).toBe(false)
    expect(backdrop.stats.alive).toBe(true)
    expect(backdrop.stats.style).toBe('mesh')
    expect(oldMount.disposed).toBe(false)
    expect(oldWrapper.removed).toBe(false)
    expect(host.children).toEqual([oldWrapper])

    expect(backdrop.setStyle('smoke')).toBe(true)
    expect(mounts).toHaveLength(2)
    expect(oldMount.disposed).toBe(true)
    expect(oldWrapper.removed).toBe(true)
    expect(host.children).toEqual([mounts[1].parent])
    expect(backdrop.stats.style).toBe('smoke')
    backdrop.destroy()
    expect(host.children).toHaveLength(0)
  })

  it('returns null when the initial mount fails and cleans up its wrapper', () => {
    const { host, doc, matchMedia } = setup()
    failNext = true
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })
    expect(backdrop).toBeNull()
    expect(host.children).toHaveLength(0)
  })

  it('skips redundant uniform uploads and matchMedia calls for unchanged parameters', () => {
    const { host, doc, matchMedia } = setup()
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })!
    const mount = mounts[0]
    expect(matchMedia).toHaveBeenCalledTimes(1)
    expect(mount.speeds).toHaveLength(1)
    expect(mount.uniforms).toHaveLength(0)

    for (let i = 0; i < 3; i++) backdrop.sync()
    expect(matchMedia).toHaveBeenCalledTimes(1)
    expect(mount.speeds).toHaveLength(1)

    backdrop.setParams({})
    expect(mount.uniforms).toHaveLength(0)
    expect(mount.speeds).toHaveLength(1)

    backdrop.setParams({ opacity: 0.4 })
    expect(mount.uniforms).toHaveLength(0)
    expect(mount.speeds).toHaveLength(2)

    backdrop.setParams({ opacity: 0.4, intensity: 0.9 })
    expect(mount.uniforms).toHaveLength(1)
    backdrop.destroy()
  })

  it('creates the noise image on the injected document and releases it on destroy', () => {
    const { host, doc, matchMedia, images } = setup()
    const globalMatch = vi.fn(() => { throw new Error('must not read global window') })
    ;(globalThis as unknown as { window: unknown }).window = { matchMedia: globalMatch, devicePixelRatio: 1 }
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'smoke',
    })!
    expect(matchMedia).toHaveBeenCalledTimes(1)
    expect(globalMatch).not.toHaveBeenCalled()
    expect(images).toHaveLength(1)
    expect(images[0].src.startsWith('data:image/png;base64,')).toBe(true)
    expect(mounts[0].uniforms).toHaveLength(0)
    expect(mounts[0].parent).toBe(host.children[0])
    backdrop.destroy()
    expect(images[0].src).toBe('')
  })
})
