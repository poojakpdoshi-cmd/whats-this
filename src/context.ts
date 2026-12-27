/**
 * Token saver: the smallest thing your AI needs to fix one problem. Only the lines behind the part
 * you tapped, what happened when it was used, and what the last edit changed there.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { resolveModule, safeProjectPath, type TraceResult } from './trace.js'
import type { ElementFacts } from './explain.js'
import { redactSecrets } from './secrets.js'

/**
 * How WhatsThis counts tokens: characters divided by 4, rounded up. It's the usual rule of thumb,
 * the same for both numbers, and anyone can check it. Your AI's own count will differ a little.
 */
export const countTokens = (text: string) => Math.ceil(text.length / 4)

const MAX_JSX_LINES = 30
const MAX_BLOCK_LINES = 60

/** Only the lines that matter: the part itself, the functions it runs, and what those use. */
export function sliceCode(root: string, trace: TraceResult, maxChars = 8000): { files: string[]; code: string } {
  const wanted = new Map<string, Set<number>>([[trace.file, new Set()]])
  for (const h of trace.handlers) for (const s of h.steps) if (s.file && s.line) wanted.set(s.file, (wanted.get(s.file) ?? new Set()).add(s.line))

  const files: string[] = []
  const parts: string[] = []
  /** Helpers that the kept code borrows from other files: which names to bring from where. */
  const borrowed = new Map<string, Set<string>>()
  let used = 0
  // Files added to the map while looping are visited too.
  for (const [file, lines] of wanted) {
    const abs = safeProjectPath(root, file)
    let text: string
    try { text = fs.readFileSync(abs!, 'utf8') } catch { continue }
    const sf = ts.createSourceFile(abs!, text, ts.ScriptTarget.Latest, true, /\.[jt]sx$|\.js$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const src = text.split('\n')
    const from = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
    const to = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.end).line + 1
    const keep = new Set<number>()
    const names = new Set<string>()
    const take = (n: ts.Node, max: number) => {
      const first = from(n), last = to(n)
      for (let l = first; l <= last; l++) if (l < first + max - 1 || l === last) keep.add(l)
      const visit = (x: ts.Node) => { if (ts.isIdentifier(x)) names.add(x.text); ts.forEachChild(x, visit) }
      visit(n)
    }

    if (file === trace.file) {
      let el = null as ts.Node | null
      const find = (n: ts.Node) => { if (el) return; if ((ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) && from(n) === trace.line) { el = n; return } ts.forEachChild(n, find) }
      find(sf)
      if (el) take(el, MAX_JSX_LINES)
      else for (let l = Math.max(1, trace.line - 5); l <= Math.min(src.length, trace.line + 5); l++) keep.add(l)
    }
    for (const name of borrowed.get(file) ?? []) names.add(name)
    for (const line of lines) {
      let best = null as ts.Node | null
      const find = (n: ts.Node) => {
        if (from(n) > line || to(n) < line) return
        if (ts.isFunctionLike(n) || ts.isVariableStatement(n)) best = n
        ts.forEachChild(n, find)
      }
      find(sf)
      if (best) take(best, MAX_BLOCK_LINES)
      else keep.add(line)
    }

    // Follow the names: state, helpers and constants that the kept code uses, and the names those use.
    const decls: { names: string[]; node: ts.Node }[] = []
    const collect = (n: ts.Node) => {
      if (ts.isVariableStatement(n)) decls.push({ names: n.declarationList.declarations.flatMap((d) => bound(d.name)), node: n })
      else if (ts.isFunctionDeclaration(n) && n.name) decls.push({ names: [n.name.text], node: n })
      // Every AI knows what useState is.
      else if (ts.isImportDeclaration(n) && !/^react(-dom.*)?$/.test((n.moduleSpecifier as ts.StringLiteral).text)) decls.push({ names: importNames(n), node: n })
      ts.forEachChild(n, collect)
    }
    collect(sf)
    const around = (n: ts.Node) => [...keep].some((l) => l > from(n) && l < to(n))
    for (let round = 0, grew = true; grew && round < 3; round++) {
      grew = false
      for (const d of decls) {
        if (keep.has(from(d.node)) || !d.names.some((x) => names.has(x))) continue
        // A name inside some other function is that function's own business.
        let owner = d.node.parent
        while (owner && !ts.isFunctionLike(owner)) owner = owner.parent
        if (owner && !around(owner)) continue
        // The component the part sits in: its first line is enough.
        if (around(d.node)) { keep.add(from(d.node)); continue }
        // An import names everything it brings. Only what was asked for counts.
        if (ts.isImportDeclaration(d.node)) { for (let l = from(d.node); l <= to(d.node); l++) keep.add(l); continue }
        take(d.node, 20); grew = true
      }
    }
    // Say which component or function each piece is in.
    const frame = (n: ts.Node) => { if (ts.isFunctionLike(n) && around(n)) keep.add(from(n)); ts.forEachChild(n, frame) }
    frame(sf)

    for (const d of decls) {
      if (!ts.isImportDeclaration(d.node) || !keep.has(from(d.node)) || d.node.importClause?.isTypeOnly) continue
      const target = resolveModule(root, abs!, (d.node.moduleSpecifier as ts.StringLiteral).text)
      if (!target) continue
      const other = path.relative(root, target).split(path.sep).join('/')
      if (wanted.size > 8 && !wanted.has(other)) continue
      if (!wanted.has(other)) wanted.set(other, new Set())
      borrowed.set(other, new Set([...(borrowed.get(other) ?? []), ...d.names.filter((x) => names.has(x))]))
    }

    const out: string[] = [`// ${file}`]
    let previous = 0
    for (const l of [...keep].sort((a, b) => a - b)) {
      if (l > src.length) continue
      if (!src[l - 1].trim()) continue
      if (l !== previous + 1) out.push(`// line ${l}`)
      out.push(src[l - 1].trimEnd())
      previous = l
    }
    if (out.length === 1) continue
    const chunk = out.join('\n')
    if (used + chunk.length > maxChars && parts.length) { parts.push(`// ${file} is part of this too, left out to stay short`); continue }
    parts.push(chunk.length > maxChars ? chunk.slice(0, maxChars) + '\n// cut here to stay short' : chunk)
    used += chunk.length
    files.push(file)
  }
  return { files, code: redactSecrets(parts.join('\n\n')).code }
}

function bound(name: ts.BindingName): string[] {
  return ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bound(e.name)))
}
function importNames(n: ts.ImportDeclaration): string[] {
  const c = n.importClause
  const b = c?.namedBindings
  return [c?.name?.text, ...(b ? (ts.isNamespaceImport(b) ? [b.name.text] : b.elements.map((e) => e.name.text)) : [])].filter((x): x is string => !!x)
}

/** What an AI would read if it opened every file behind this part, start to end. */
export function wholeFiles(root: string, files: string[]): string {
  return files.map((f) => { try { return fs.readFileSync(safeProjectPath(root, f)!, 'utf8') } catch { return '' } }).join('\n')
}

export interface Problem {
  /** The person's own words, or what Break check found. */
  problem: string
  live?: string[]
  /** What the last edit changed, as small diffs. */
  edit?: string
  /** Not a problem but a wish: "make this button bigger". */
  wish?: boolean
  /** Where else this shows, so the AI looks there too. */
  uses?: string[]
}

export interface FixContext { text: string; tokens: number; wholeTokens: number; files: string[] }

export function fixContext(root: string, trace: TraceResult | null, facts: ElementFacts | null, p: Problem): FixContext {
  const slice = trace ? sliceCode(root, trace) : { files: [], code: '' }
  const files = [...new Set([...(trace?.files ?? []), ...slice.files])]
  const steps = trace?.handlers.flatMap((h) => [`${h.event}:`, ...h.steps.map((s) => `${'  '.repeat(s.depth)}- ${s.text}`)]) ?? []
  const text = [
    p.wish ? `What I want: ${p.problem || 'Suggest one small improvement for this part of my app, and ask me before you make it.'}` : `Problem: ${p.problem || 'Something is wrong with this part of my app.'}`,
    trace && facts ? `Where: ${facts.kind}${facts.label ? ` that says "${facts.label}"` : ''}, in ${trace.file} line ${trace.line}${facts.components.length ? ` (${facts.components.join(' > ')})` : ''}.` : '',
    p.live?.length ? ['What happened when it was used:', ...p.live.map((l) => (/^[-•]/.test(l) ? l : `- ${l}`))].join('\n') : '',
    !p.live?.length && steps.length ? ['What the code does:', ...steps].join('\n') : '',
    p.uses?.length ? `Good to know: ${p.uses.join(' ')} If it should change here only, ask me first.` : '',
    p.edit ? ['It started after this edit ("-" is before, "+" is now):', '```diff', redactSecrets(p.edit).code, '```'].join('\n') : '',
    slice.code ? ['The code behind it, only the lines that matter:', '```tsx', slice.code, '```'].join('\n') : '',
    `${p.wish ? 'Do only this' : 'Fix only this'}, with the smallest change. Keep everything else${p.edit ? ', and what the edit was meant to do,' : ''} working. These lines should be enough, so open other files only if you really need them. Then tell me in simple words what you changed and how to check it.`,
  ].filter(Boolean).join('\n\n')
  return { text, tokens: countTokens(text), wholeTokens: countTokens(wholeFiles(root, files)), files }
}
