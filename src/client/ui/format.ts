/**
 * Pure display formatting helpers shared across feature views.
 * @module @alexpeng/dsh-custom-plugin/client/ui/format
 */

export const formatTokenCount = (value: number): string => Math.round(value).toLocaleString('zh-CN')
