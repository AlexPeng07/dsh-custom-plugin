import { afterEach, describe, expect, it, vi } from 'vitest'

interface MockMountRecord {
  parent: FakeWrapper
  disposed: boolean
  uniforms: unknown[]
  speeds: number[]
  minPixelRatios: number[]
  maxPixels: number[]
  minPixelRatioCalls: number[]
  maxPixelCalls: number[]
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
  constructor(
    parent: FakeWrapper,
    _fragment: string,
    _uniforms: unknown,
    _attrs: unknown,
    _speed: number,
    _frame: number | undefined,
    minPixelRatio: number,
    maxPixelCount: number,
  ) {
    if (failNext) {
      failNext = false
      throw new Error('shader compile failed')
    }
    this.record = {
      parent,
      disposed: false,
      uniforms: [],
      speeds: [],
      minPixelRatios: [minPixelRatio],
      maxPixels: [maxPixelCount],
      minPixelRatioCalls: [],
      maxPixelCalls: [],
    }
    mounts.push(this.record)
  }
  setSpeed(speed: number): void { this.record.speeds.push(speed) }
  setUniforms(uniforms: unknown): void { this.record.uniforms.push(uniforms) }
  setMinPixelRatio(value: number): void {
    this.record.minPixelRatios.push(value)
    this.record.minPixelRatioCalls.push(value)
  }
  setMaxPixelCount(value: number): void {
    this.record.maxPixels.push(value)
    this.record.maxPixelCalls.push(value)
  }
  dispose(): void { this.record.disposed = true }
}

vi.mock('@paper-design/shaders', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@paper-design/shaders')>()
  return { ...actual, ShaderMount: MockShaderMount }
})

const {
  createShaderBackdrop,
  prewarmShaderNoise,
  prewarmShaderStyle,
  SHADER_ADAPT,
  SHADER_QUALITY_LEVELS,
  SHADER_MAX_PIXELS,
} = await import('../src/client/bg-shader.ts')

const previousWindow = (globalThis as { window?: unknown }).window
const previousRaf = globalThis.requestAnimationFrame
const previousCancel = globalThis.cancelAnimationFrame

afterEach(() => {
  vi.restoreAllMocks()
  ;(globalThis as { window?: unknown }).window = previousWindow
  globalThis.requestAnimationFrame = previousRaf
  globalThis.cancelAnimationFrame = previousCancel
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

function installRaf() {
  const queue = new Map<number, FrameRequestCallback>()
  let nextId = 1
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    const id = nextId++
    queue.set(id, cb)
    return id
  }) as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = ((id: number) => { queue.delete(id) }) as typeof cancelAnimationFrame
  const pump = (ts: number): void => {
    const pending = [...queue.entries()]
    queue.clear()
    for (const [, cb] of pending) cb(ts)
  }
  return { queue, pump }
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

  it('creates the noise image on the injected document and reuses it across backdrops', () => {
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
    // The shared decoded image stays cached so the next noise style mounts
    // with its sampler immediately instead of decoding/remounting.
    expect(images[0].src.startsWith('data:image/png;base64,')).toBe(true)

    const second = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'smoke',
    })!
    expect(images).toHaveLength(1)
    expect(mounts).toHaveLength(2)
    second.destroy()
  })
})

describe('shader idle prewarm', () => {
  it('compiles one style on a throwaway mount and releases it immediately', () => {
    const { doc, matchMedia } = setup()
    const before = mounts.length
    expect(prewarmShaderStyle('mesh', doc as never, { devicePixelRatio: 1, matchMedia } as never)).toBe(true)
    expect(mounts).toHaveLength(before + 1)
    expect(mounts[before].disposed).toBe(true)
    expect(mounts[before].parent.removed).toBe(true)
  })

  it('prepares the shared noise image once per document without creating a mount', () => {
    const { doc, images } = setup()
    prewarmShaderNoise(doc as never)
    prewarmShaderNoise(doc as never)
    expect(images).toHaveLength(1)
    expect(images[0].src.startsWith('data:image/png;base64,')).toBe(true)
  })
})

describe('shader cross-fade, focus pause and adaptive quality', () => {
  it('cross-fades a style switch over 200ms and disposes the old mount afterwards', () => {
    const { host, doc, matchMedia } = setup()
    const raf = installRaf()
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })!
    const oldMount = mounts[0]
    const oldWrapper = oldMount.parent
    expect(backdrop.setStyle('dither')).toBe(true)
    expect(mounts).toHaveLength(2)
    const newMount = mounts[1]
    expect(oldMount.disposed).toBe(false)
    expect(oldWrapper.removed).toBe(false)
    expect(host.children).toHaveLength(2)
    expect(newMount.parent.style.opacity).toBe('0')

    raf.pump(1000)
    expect(oldMount.disposed).toBe(false)
    raf.pump(1100)
    expect(oldMount.disposed).toBe(false)
    expect(host.children).toHaveLength(2)
    raf.pump(1200)
    expect(oldMount.disposed).toBe(true)
    expect(oldWrapper.removed).toBe(true)
    expect(host.children).toEqual([newMount.parent])
    backdrop.destroy()
  })

  it('crossfades in from transparent over 200ms when replacing another tier', () => {
    const { host, doc, matchMedia } = setup()
    const raf = installRaf()
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })!
    const wrapper = mounts[0].parent
    let done = 0
    backdrop.crossfadeIn(() => { done++ })
    expect(wrapper.style.opacity).toBe('0')
    raf.pump(1000)
    expect(done).toBe(0)
    raf.pump(1100)
    expect(Number(wrapper.style.opacity)).toBeGreaterThan(0)
    expect(Number(wrapper.style.opacity)).toBeLessThan(0.36)
    expect(done).toBe(0)
    raf.pump(1200)
    expect(done).toBe(1)
    expect(Number(wrapper.style.opacity)).toBeCloseTo(0.36, 5)
    backdrop.destroy()
  })

  it('pauses on window blur and resumes on focus', () => {
    const { host, doc, matchMedia } = setup()
    const listeners = new Map<string, () => void>()
    const win = {
      devicePixelRatio: 1,
      matchMedia,
      addEventListener(type: string, listener: () => void) { listeners.set(type, listener) },
      removeEventListener(type: string) { listeners.delete(type) },
    }
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: win as never,
      host: host as never,
      style: 'mesh',
    })!
    const mount = mounts[0]
    listeners.get('blur')?.()
    expect(mount.speeds.at(-1)).toBe(0)
    listeners.get('focus')?.()
    expect(mount.speeds.at(-1)).toBe(0.5)
    backdrop.destroy()
    expect(listeners.has('blur')).toBe(false)
    expect(listeners.has('focus')).toBe(false)
  })

  it('steps quality down on sustained low fps and back up only after hysteresis', () => {
    const { host, doc, matchMedia } = setup()
    const raf = installRaf()
    const backdrop = createShaderBackdrop({
      doc: doc as never,
      win: { devicePixelRatio: 1, matchMedia } as never,
      host: host as never,
      style: 'mesh',
    })!
    const mount = mounts[0]
    expect(backdrop.stats.level).toBe(0)
    expect(mount.maxPixels[0]).toBe(SHADER_MAX_PIXELS)
    expect(mount.minPixelRatios[0]).toBe(1)

    // 10fps for two 1s windows: one window is not enough, two degrade a level.
    let ts = 1000
    const drive = (stepMs: number, frames: number): void => {
      for (let i = 0; i < frames; i++) {
        ts += stepMs
        raf.pump(ts)
      }
    }
    drive(100, 11)
    expect(backdrop.stats.level).toBe(0)
    drive(100, 11)
    expect(backdrop.stats.level).toBe(1)
    expect(mount.maxPixelCalls.at(-1)).toBe(SHADER_QUALITY_LEVELS[1].maxPixels)
    expect(mount.minPixelRatioCalls.at(-1)).toBe(SHADER_QUALITY_LEVELS[1].minPixelRatio)

    // Borderline fps (between degrade and recover) never oscillates.
    drive(25, 40)
    drive(25, 40)
    expect(backdrop.stats.level).toBe(1)

    // High fps needs SHADER_ADAPT.recoverWindows full windows before upgrading.
    for (let window = 1; window <= SHADER_ADAPT.recoverWindows; window++) {
      drive(10, 100)
      if (window < SHADER_ADAPT.recoverWindows) expect(backdrop.stats.level).toBe(1)
    }
    expect(backdrop.stats.level).toBe(0)
    expect(mount.maxPixelCalls.at(-1)).toBe(SHADER_MAX_PIXELS)
    expect(mount.minPixelRatioCalls.at(-1)).toBe(1)
    backdrop.destroy()
  })
})
