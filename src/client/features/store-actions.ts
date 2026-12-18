/**
 * Store mutation helpers shared by every feature controller: toasts and the
 * ask/confirm modal requests. Kept separate from the entry module so feature
 * wiring receives them through the runtime contracts.
 * @module @alexpeng/dsh-custom-plugin/client/features/store-actions
 */

import type { PluginStore, StoreActions } from './runtime.ts'

export function createStoreActions(store: PluginStore): StoreActions {
  const { S, setS } = store
  function toast(text: string, kind?: string, action?: { label: string; run: () => void } | null): void {
    const id = Date.now() + Math.floor(Math.random() * 9999)
    const item = { id, text, kind: kind ?? 'info', action: action ?? null }
    // Auto-dismiss timing and hover-pause live in ToastStack; the store only
    // holds the visible queue.
    S.toasts = S.toasts.concat(item).slice(-3)
    setS({ toasts: S.toasts })
  }
  function dismissToast(id: number): void {
    S.toasts = S.toasts.filter((item) => item.id !== id)
    setS({ toasts: S.toasts })
  }
  function askText(title: string, value: string, cb: (text: string) => void, allowEmpty = false): void {
    setS({ ask: { title, value: value ?? '', cb, allowEmpty } })
  }
  function askConfirm(message: string, cb: (ok: boolean) => void): void {
    setS({ confirmAsk: { message, cb } })
  }
  return { toast, dismissToast, askText, askConfirm }
}
