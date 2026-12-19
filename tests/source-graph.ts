/**
 * Shared file-discovery and import helpers for the static architecture guards.
 * Imports are parsed with the TypeScript AST so `import type`, re-exports and
 * dynamic `import('…')` are all resolved, and type-only bindings can be told
 * apart from runtime (value) imports without regex guesswork.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import ts from 'typescript'

/** One module specifier and whether it survives type erasure as a runtime edge. */
export interface ModuleImport {
  readonly specifier: string
  readonly value: boolean
}

/** TypeScript source files under `dir` (recursive unless `recursive` is false). */
export function listSourceFiles(dir: string, recursive = true): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (recursive) out.push(...listSourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function hasValueImportClause(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause
  if (clause === undefined) return true
  if (clause.isTypeOnly) return false
  if (clause.name !== undefined) return true
  const bindings = clause.namedBindings
  if (bindings === undefined) return true
  if (ts.isNamespaceImport(bindings)) return true
  return bindings.elements.length === 0 || bindings.elements.some((element) => !element.isTypeOnly)
}

function hasValueExportDeclaration(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return false
  const clause = node.exportClause
  if (clause === undefined) return true
  if (ts.isNamespaceExport(clause)) return true
  return clause.elements.length === 0 || clause.elements.some((element) => !element.isTypeOnly)
}

/** All module specifiers of `file` (relative and package), with a runtime flag. */
export function moduleImportsOf(file: string): ModuleImport[] {
  const text = readFileSync(file, 'utf8')
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
  const found = new Map<string, boolean>()
  const add = (specifier: string, value: boolean): void => {
    found.set(specifier, (found.get(specifier) ?? false) || value)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      add(node.moduleSpecifier.text, hasValueImportClause(node))
    } else if (
      ts.isExportDeclaration(node)
      && node.moduleSpecifier !== undefined
      && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      add(node.moduleSpecifier.text, hasValueExportDeclaration(node))
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const expression = node.moduleReference.expression
      if (ts.isStringLiteralLike(expression)) add(expression.text, true)
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const argument = node.arguments[0]
      if (argument !== undefined && ts.isStringLiteralLike(argument)) add(argument.text, true)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return [...found.entries()].map(([specifier, value]) => ({ specifier, value }))
}

/** Resolved relative import/re-export targets of `file`, relative to `base`
 * with forward slashes. Non-relative (package) imports are ignored. */
export function relativeImportsOf(file: string, base: string): string[] {
  const specs: string[] = []
  for (const { specifier } of moduleImportsOf(file)) {
    if (!specifier.startsWith('.')) continue
    specs.push(normalize(relative(base, resolve(dirname(file), specifier))).replaceAll('\\', '/'))
  }
  return [...new Set(specs)]
}
