import { describe, expect, it } from 'vitest'
import { applyDocumentTheme } from '../src/client/ui/overlays.tsx'

function fakeDoc(): { doc: Document; classes: Set<string> } {
  const classes = new Set<string>()
  const doc = {
    documentElement: {
      classList: {
        toggle(name: string, on: boolean) {
          if (on) classes.add(name)
          else classes.delete(name)
        },
      },
    },
  } as unknown as Document
  return { doc, classes }
}

describe('applyDocumentTheme', () => {
  it('mirrors the plugin theme onto the document that owns a floating surface', () => {
    const { doc, classes } = fakeDoc()
    applyDocumentTheme(doc, true)
    expect(classes.has('vx-dark')).toBe(true)
    expect(classes.has('vx-light')).toBe(false)
    applyDocumentTheme(doc, false)
    expect(classes.has('vx-dark')).toBe(false)
    expect(classes.has('vx-light')).toBe(true)
  })

  it('is a no-op when the surface has no owner document', () => {
    expect(() => applyDocumentTheme(null, true)).not.toThrow()
    expect(() => applyDocumentTheme(undefined, false)).not.toThrow()
  })
})
