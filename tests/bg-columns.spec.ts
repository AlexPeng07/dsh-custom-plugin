import { describe, expect, it } from 'vitest'
import { findCenterColumnElement, measureCenterColumn, type ColumnNodeLike } from '../src/client/bg-columns.ts'

class FakeNode implements ColumnNodeLike {
  parentElement: ColumnNodeLike | null = null
  children: ColumnNodeLike[] = []
  constructor(private readonly rect: { left: number; top: number; width: number; height: number }) {}
  getBoundingClientRect() { return this.rect }
  contains(other: ColumnNodeLike): boolean {
    if (other === this) return true
    return this.children.some((child) => child.contains(other))
  }
  append(child: FakeNode): FakeNode {
    child.parentElement = this
    this.children.push(child)
    return child
  }
}

function rect(x: number, y: number, width: number, height: number) {
  return { left: x, top: y, width, height }
}

describe('measureCenterColumn', () => {
  it('returns the centre column between the sidebar and an open right panel', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 0, 280, 822)))       // sidebar
    const center = frame.append(new FakeNode(rect(280, 0, 1000, 822)))
    frame.append(new FakeNode(rect(0, 792, 1280, 30)))     // bottom row
    frame.append(new FakeNode(rect(0, 0, 1280, 822)))      // overlay layer
    const composer = center.append(new FakeNode(rect(420, 700, 708, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822))
      .toEqual({ x: 280, y: 0, w: 1000, h: 822 })
    // The observer-driven veil needs the same element, not only its rect.
    expect(findCenterColumnElement({ body }, composer, 1280, 822)).toBe(center)
  })

  it('keeps the centre column when the sidebar collapses to the 56 px rail', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 0, 56, 822)))
    const center = frame.append(new FakeNode(rect(56, 0, 1224, 822)))
    const composer = center.append(new FakeNode(rect(300, 700, 708, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822))
      .toEqual({ x: 56, y: 0, w: 1224, h: 822 })
  })

  it('stops at the centre column when the right panel takes its track', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 0, 280, 822)))
    const center = frame.append(new FakeNode(rect(280, 0, 424, 822)))
    frame.append(new FakeNode(rect(704, 0, 576, 822)))     // right panel
    const composer = center.append(new FakeNode(rect(290, 700, 404, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822))
      .toEqual({ x: 280, y: 0, w: 424, h: 822 })
  })

  it('returns null when there is no side column to protect', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    const center = frame.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 792, 1280, 30)))
    const composer = center.append(new FakeNode(rect(286, 700, 708, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822)).toBeNull()
  })

  it('treats the absolutely positioned drawer sidebar as the side column', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    const drawer = frame.append(new FakeNode(rect(0, 0, 280, 822)))
    const center = frame.append(new FakeNode(rect(0, 0, 1280, 822)))
    const composer = center.append(new FakeNode(rect(286, 700, 708, 64)))
    drawer.append(new FakeNode(rect(10, 10, 260, 40)))
    expect(measureCenterColumn({ body }, composer, 1280, 822))
      .toEqual({ x: 0, y: 0, w: 1280, h: 822 })
  })

  it('skips a narrow nested row and keeps walking to the shell frame', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 0, 280, 822)))
    const center = frame.append(new FakeNode(rect(280, 0, 1000, 822)))
    const row = center.append(new FakeNode(rect(350, 100, 700, 300)))
    row.append(new FakeNode(rect(360, 110, 40, 40)))
    const composer = row.append(new FakeNode(rect(420, 700, 700, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822))
      .toEqual({ x: 280, y: 0, w: 1000, h: 822 })
  })

  it('refuses a centre column narrower than 320 px', () => {
    const body = new FakeNode(rect(0, 0, 1280, 822))
    const frame = body.append(new FakeNode(rect(0, 0, 1280, 822)))
    frame.append(new FakeNode(rect(0, 0, 420, 822)))
    const center = frame.append(new FakeNode(rect(420, 0, 300, 822)))
    frame.append(new FakeNode(rect(720, 0, 560, 822)))
    const composer = center.append(new FakeNode(rect(430, 700, 280, 64)))
    expect(measureCenterColumn({ body }, composer, 1280, 822)).toBeNull()
  })
})
