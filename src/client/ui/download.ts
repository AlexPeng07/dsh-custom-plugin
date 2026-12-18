/**
 * Browser download helper extracted from the client entry: creates a Blob URL,
 * clicks a temporary anchor and revokes the URL after the browser starts the
 * download.
 * @module @alexpeng/dsh-custom-plugin/client/ui/download
 */

export function downloadText(content: string, fileName: string, mime: string): void {
  const d = typeof document !== 'undefined' ? document : null
  if (d === null) throw new Error('no document')
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = d.createElement('a')
  a.href = url
  a.download = fileName
  d.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => { try { URL.revokeObjectURL(url) } catch { /* revoked already */ } }, 30000)
}
