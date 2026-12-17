/**
 * In-place Mermaid rendering over the GUI's code-block DOM, extracted from the
 * React component so it can be benchmarked and tested without mounting the
 * whole shell.
 *
 * Behaviour is deliberately unchanged: the GUI-owned `<pre>` node is never
 * moved, the plugin-owned wrapper is inserted before the block and toggles the
 * block's `display`, a failed render keeps the raw fence plus a retry marker,
 * and a theme flip invalidates the rendered-SVG memo.
 * @module @alexpeng/dsh-custom-plugin/client/mermaid-scan
 */

import { isGenericInfostring, isMermaidCode, normalizeMermaidText } from './mermaid-code.ts'
import { removeLegacyMermaidErrors } from './mermaid-render.ts'
import type { MermaidRenderResult } from './mermaid-render.ts'
import { mermaidCodeKey } from './timeline-diff.ts'
import { mermaidLiveUrl } from './mermaid-url.ts'

export interface MermaidScanDeps {
  ensureMermaid(): Promise<boolean>
  renderMermaid(code: string, dark: boolean): Promise<MermaidRenderResult>
}

export interface MermaidScanner {
  scan(dark: boolean): Promise<void>
  restore(): void
}

export function createMermaidScanner(deps: MermaidScanDeps): MermaidScanner {
  /** Blocks with a render already in flight (WeakSet: dead blocks drop out). */
  const inflight = new WeakSet<HTMLElement>()
  /** Previous scan theme; a flip invalidates rendered-SVG memoization. */
  let lastDark: boolean | null = null
  /** Bumped by `restore`: an in-flight scan/render from an older generation
   * must not touch the DOM or insert a wrapper after the feature is off. */
  let epoch = 0
  let targetSeq = 0

  /** The banner's language label: `.md-code-block > bannerWrap > banner >
   * infostring` is the GUI CodeBlock's stable shape (its CSS classes are
   * hashed, the structure is not). */
  function blockInfostring(block: HTMLElement): string | null {
    const info = block.querySelector(':scope > div:first-child > div:first-child > div:first-child')
    return info !== null ? info.textContent ?? '' : null
  }

  /** Raw fence text: the GUI keeps unknown languages (mermaid among them) on
   * the plain `<pre><code>` path, so `pre` always carries the source. */
  function blockCodeText(block: HTMLElement): string | null {
    const pre = block.querySelector('pre')
    return pre !== null ? pre.textContent ?? '' : null
  }

  /** Stable per-block id shared with its wrapper through `data-vx-mmd-target`,
   * so a node inserted between wrapper and block cannot orphan the mapping. */
  function blockTargetId(block: HTMLElement): string {
    const existing = block.dataset.vxMmdTarget
    if (existing !== undefined && existing !== '') return existing
    let id = ''
    const d = typeof document !== 'undefined' ? document : null
    do {
      id = `vx-mmdt-${++targetSeq}`
    } while (d !== null && d.querySelector(`.md-code-block[data-vx-mmd-target="${id}"]`) !== null)
    block.dataset.vxMmdTarget = id
    return id
  }

  function findTargetBlock(wrap: HTMLElement, d: Document): HTMLElement | null {
    const targetId = wrap.dataset.vxMmdTarget
    if (targetId !== undefined && targetId !== '') {
      return d.querySelector<HTMLElement>(`.md-code-block[data-vx-mmd-target="${targetId}"]`)
    }
    const next = wrap.nextElementSibling
    if (next !== null && next.classList.contains('md-code-block')) return next as HTMLElement
    return null
  }

  function findWrapForBlock(block: HTMLElement, d: Document): HTMLElement | null {
    const targetId = block.dataset.vxMmdTarget
    if (targetId !== undefined && targetId !== '') {
      const byTarget = d.querySelector<HTMLElement>(`.vx-mmd-wrap[data-vx-mmd-target="${targetId}"]`)
      if (byTarget !== null) return byTarget
    }
    const prev = block.previousElementSibling
    if (prev !== null && prev.classList.contains('vx-mmd-wrap')) return prev as HTMLElement
    return null
  }

  function restoreBlock(block: HTMLElement, clearTarget: boolean): void {
    block.style.display = ''
    delete block.dataset.vxMmd
    delete block.dataset.vxMmdFail
    if (clearTarget) delete block.dataset.vxMmdTarget
  }

  /** Insert/refresh the diagram wrapper before one code block. Never moves
   * GUI-owned nodes — React keeps reconciling its tree; the block is only
   * visually swapped with the diagram stage via display. */
  async function renderInPlace(block: HTMLElement, code: string, dark: boolean, runEpoch: number): Promise<void> {
    const key = mermaidCodeKey(code)
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    const existingWrap = findWrapForBlock(block, d)
    if (block.dataset.vxMmd === key && existingWrap !== null) {
      if (existingWrap.nextElementSibling !== block && block.parentElement !== null) {
        block.parentElement.insertBefore(existingWrap, block)
      }
      return
    }
    const ready = await deps.ensureMermaid()
    if (runEpoch !== epoch) return
    if (!ready) {
      // Engine unreachable: keep the code visible; a later scan retries once
      // the engine becomes ready (ensureMermaid clears the fail marker then).
      block.dataset.vxMmdFail = key
      return
    }
    const r = await deps.renderMermaid(code, dark)
    if (runEpoch !== epoch) return
    if (!r.ok) { block.dataset.vxMmdFail = key; return }
    delete block.dataset.vxMmdFail
    // Re-read after the awaits: React may have re-rendered the conversation
    // and inserted nodes around the wrapper/block pair.
    let wrap = findWrapForBlock(block, d)
    const targetId = block.dataset.vxMmdTarget ?? blockTargetId(block)
    if (wrap === null) {
      wrap = d.createElement('div')
      wrap.className = 'vx-mmd-wrap'
      wrap.dataset.vxMmdTarget = targetId
      block.parentElement?.insertBefore(wrap, block)
      const bar = d.createElement('div')
      bar.className = 'vx-mmd-bar'
      const diagramBtn = d.createElement('button')
      diagramBtn.type = 'button'
      diagramBtn.className = 'vx-mmd-btn active'
      diagramBtn.textContent = '图表'
      const codeBtn = d.createElement('button')
      codeBtn.type = 'button'
      codeBtn.className = 'vx-mmd-btn'
      codeBtn.textContent = '代码'
      const live = d.createElement('a')
      live.className = 'vx-mmd-live'
      live.target = '_blank'
      live.rel = 'noopener noreferrer'
      live.textContent = 'mermaid.live'
      void mermaidLiveUrl(code).then((url) => { live.href = url }).catch(() => {})
      bar.append(diagramBtn, codeBtn, live)
      const stage = d.createElement('div')
      stage.className = 'vx-mmd-stage'
      wrap.append(bar, stage)
      const showDiagram = (): void => {
        stage.style.display = ''
        block.style.display = 'none'
        diagramBtn.classList.add('active')
        codeBtn.classList.remove('active')
      }
      const showCode = (): void => {
        stage.style.display = 'none'
        block.style.display = ''
        diagramBtn.classList.remove('active')
        codeBtn.classList.add('active')
      }
      diagramBtn.addEventListener('click', showDiagram)
      codeBtn.addEventListener('click', showCode)
      showDiagram()
    } else {
      wrap.dataset.vxMmdTarget = targetId
      if (wrap.nextElementSibling !== block && block.parentElement !== null) {
        block.parentElement.insertBefore(wrap, block)
      }
    }
    const stage = wrap.querySelector('.vx-mmd-stage')
    if (stage === null) return
    stage.innerHTML = r.svg
    block.dataset.vxMmd = key
  }

  /** Scan every chat code block and render the mermaid ones in place. */
  async function scan(dark: boolean): Promise<void> {
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    const runEpoch = epoch
    if (lastDark !== null && lastDark !== dark) {
      // Theme flipped: drop the memo so existing diagrams re-render.
      for (const block of Array.from(d.querySelectorAll<HTMLElement>('.md-code-block'))) delete block.dataset.vxMmd
    }
    lastDark = dark
    removeLegacyMermaidErrors(d)
    // Drop wrappers whose code block left the DOM or is no longer adjacent.
    // Look the block up by its dataset id (not only nextElementSibling): a
    // node inserted between the pair must restore the hidden block instead of
    // orphaning it permanently.
    for (const wrap of Array.from(d.querySelectorAll<HTMLElement>('.vx-mmd-wrap'))) {
      if (runEpoch !== epoch) return
      const targetId = wrap.dataset.vxMmdTarget
      const target = findTargetBlock(wrap, d)
      const next = wrap.nextElementSibling
      const adjacent = targetId !== undefined && targetId !== ''
        ? target !== null && next === target
        : target !== null && next !== null && next.classList.contains('md-code-block')
      if (adjacent) continue
      if (target !== null) restoreBlock(target, true)
      wrap.remove()
    }
    for (const block of Array.from(d.querySelectorAll<HTMLElement>('.md-code-block'))) {
      if (runEpoch !== epoch) return
      if (inflight.has(block)) continue
      const codeRaw = blockCodeText(block)
      if (codeRaw === null) continue
      const code = normalizeMermaidText(codeRaw).trim()
      if (code === '') continue
      const key = mermaidCodeKey(code)
      const info = blockInfostring(block)
      const definite = info !== null && info.trim().toLowerCase() === 'mermaid'
      if (definite) {
        // Settled ```mermaid fence: only guard against a lone keyword line.
        if (code.split('\n').filter((l) => l.trim() !== '').length < 2) continue
      } else {
        // Blank (streaming) or generic banner: content heuristics decide, so a
        // streaming mindmap previews as soon as it is complete enough and a
        // named foreign language (python etc.) is never touched.
        if (!isGenericInfostring(info)) continue
        if (!isMermaidCode(codeRaw)) continue
      }
      if (block.dataset.vxMmd === key || block.dataset.vxMmdFail === key) continue
      inflight.add(block)
      try {
        await renderInPlace(block, code, dark, runEpoch)
      } finally {
        inflight.delete(block)
      }
      if (runEpoch !== epoch) return
    }
  }

  /** Undo in-place rendering (feature toggled off): remove wrappers, unhide
   * code blocks. Diagram DOM is plugin-owned, so removal is safe. */
  function restore(): void {
    epoch++
    const d = typeof document !== 'undefined' ? document : null
    if (d === null) return
    for (const wrap of Array.from(d.querySelectorAll<HTMLElement>('.vx-mmd-wrap'))) {
      const target = findTargetBlock(wrap, d)
      if (target !== null) restoreBlock(target, true)
      wrap.remove()
    }
    for (const block of Array.from(d.querySelectorAll<HTMLElement>('.md-code-block'))) {
      if (block.dataset.vxMmd !== undefined || block.dataset.vxMmdTarget !== undefined || block.dataset.vxMmdFail !== undefined) {
        block.style.display = ''
      }
      delete block.dataset.vxMmd
      delete block.dataset.vxMmdFail
      delete block.dataset.vxMmdTarget
    }
  }

  return { scan, restore }
}
