/**
 * Pure prompt-template variable resolution for the template dialog.
 * @module @alexpeng/dsh-custom-plugin/client/ui/template-model
 */

import { fillPromptTemplate, promptVariables } from '../../shared/productivity.ts'

export interface TemplateFill {
  names: string[]
  missing: string[]
  text: string
  complete: boolean
}

/** Resolve the template's variables, report blanks and fill the final text. */
export function fillTemplateValues(text: string, values: Record<string, string>): TemplateFill {
  const names = promptVariables(text)
  const missing = names.filter((name) => (values[name] ?? '').trim() === '')
  return {
    names,
    missing,
    text: fillPromptTemplate(text, values),
    complete: missing.length === 0,
  }
}
