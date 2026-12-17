import { describe, expect, it } from 'vitest'
import { fillTemplateValues } from '../src/client/ui/template-model.ts'

describe('fillTemplateValues', () => {
  it('reports unique variable names and missing whitespace-only values', () => {
    const result = fillTemplateValues('你好 {{name}}，{{name}} 的 {{topic}}', { name: '小明', topic: '   ' })
    expect(result.names).toEqual(['name', 'topic'])
    expect(result.missing).toEqual(['topic'])
    expect(result.complete).toBe(false)
    expect(result.text).toBe('你好 小明，小明 的    ')
  })

  it('fills a complete template and leaves literal text untouched', () => {
    const result = fillTemplateValues('{{a}} + {{b}} = {{sum}}', { a: '1', b: '2', sum: '3' })
    expect(result.missing).toEqual([])
    expect(result.complete).toBe(true)
    expect(result.text).toBe('1 + 2 = 3')
  })

  it('handles templates without variables', () => {
    const result = fillTemplateValues('纯文本内容', {})
    expect(result.names).toEqual([])
    expect(result.missing).toEqual([])
    expect(result.complete).toBe(true)
    expect(result.text).toBe('纯文本内容')
  })
})
