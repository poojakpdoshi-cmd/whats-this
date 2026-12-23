/**
 * Finds what runs when you click an element, by reading the source code
 * (no model, no running the app). One hop deep: the handler, plus what the
 * functions it calls do with the network, storage or page address.
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { parseLoc } from './loc.js'

export interface TraceStep {
  kind: 'run' | 'call' | 'state' | 'network' | 'database' | 'storage' | 'navigate' | 'prop' | 'popup' | 'prevent' | 'package'
  text: string
  /** 0 = done by the handler itself, 1 = done by a function it calls */
  depth: number
  /** For data that leaves the page: where it goes, in plain words ("your server at /api/orders"). */
  where?: string
  file?: string
  line?: number
}

export interface HandlerTrace {
  event: string
  steps: TraceStep[]
}

export interface TraceResult {
  file: string
  line: number
  handlers: HandlerTrace[]
  files: string[]
}

const SOURCE_EXT = ['.tsx', '.ts', '.jsx', '.js']
const EVENTS: Record<string, string> = {
  onClick: 'When you click it', onSubmit: 'When you submit it', onChange: 'When you change it',
  onInput: 'When you type in it', onKeyDown: 'When you press a key in it', onBlur: 'When you leave it',
  onFocus: 'When you select it', onDoubleClick: 'When you double-click it',
}

const short = (file: string) => file.split('/').slice(-2).join('/').replace(/^src\//, '')

interface FileInfo {
  rel: string
  abs: string
  sf: ts.SourceFile
}

const MAX_FILE_BYTES = 1_000_000
const cache = new Map<string, { mtimeMs: number; info: FileInfo }>()

function readSource(root: string, abs: string): FileInfo | null {
  try {
    const stat = fs.statSync(abs)
    // Very large files are usually generated or bundled code, not something to explain.
    if (stat.size > MAX_FILE_BYTES) return null
    const hit = cache.get(abs)
    if (hit && hit.mtimeMs === stat.mtimeMs) return hit.info
    const code = fs.readFileSync(abs, 'utf8')
    const kind = abs.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(abs, code, ts.ScriptTarget.Latest, true, abs.endsWith('.js') ? ts.ScriptKind.JSX : kind)
    const info = { abs, sf, rel: path.relative(root, abs).split(path.sep).join('/') }
    cache.set(abs, { mtimeMs: stat.mtimeMs, info })
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
    return info
  } catch {
    return null
  }
}

/** Only files inside the project, never node_modules or env files. */
export function safeProjectPath(root: string, rel: string): string | null {
  if (!rel || rel.includes('\0')) return null
  const abs = path.resolve(root, rel)
  const inside = abs.startsWith(path.resolve(root) + path.sep)
  if (!inside || abs.includes(`${path.sep}node_modules${path.sep}`)) return null
  if (!SOURCE_EXT.includes(path.extname(abs))) return null
  return abs
}

function resolveModule(root: string, fromAbs: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec)
  else if (spec.startsWith('@/') || spec.startsWith('~/')) base = path.resolve(root, 'src', spec.slice(2))
  else return null
  const tries = [base, ...SOURCE_EXT.map((e) => base + e), ...SOURCE_EXT.map((e) => path.join(base, 'index' + e))]
  for (const t of tries) {
    if (fs.existsSync(t) && fs.statSync(t).isFile()) return safeProjectPath(root, path.relative(root, t))
  }
  return null
}

const lineOf = (sf: ts.SourceFile, node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

type FnNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration

interface Scope {
  functions: Map<string, FnNode[]>
  imports: Map<string, { spec: string; name: string }>
  setters: Map<string, string>
  params: Set<string>
}

function scan(sf: ts.SourceFile): Scope {
  const scope: Scope = { functions: new Map(), imports: new Map(), setters: new Map(), params: new Set() }
  const addFn = (name: string, fn: FnNode) => scope.functions.set(name, [...(scope.functions.get(name) ?? []), fn])
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      const clause = node.importClause
      if (clause?.name) scope.imports.set(clause.name.text, { spec, name: 'default' })
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) scope.imports.set(el.name.text, { spec, name: (el.propertyName ?? el.name).text })
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name) addFn(node.name.text, node)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) addFn(node.name.text, node.initializer)
    // const [paying, setPaying] = useState(...)
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer && ts.isCallExpression(node.initializer) &&
        /^use(State|Reducer)$/.test(node.initializer.expression.getText(sf).replace(/^React\./, ''))) {
      const [value, setter] = node.name.elements
      if (setter && ts.isBindingElement(setter) && ts.isIdentifier(setter.name)) {
        scope.setters.set(setter.name.text, value && ts.isBindingElement(value) && ts.isIdentifier(value.name) ? value.name.text : 'a value')
      }
    }
    if (ts.isParameter(node)) {
      if (ts.isObjectBindingPattern(node.name)) for (const el of node.name.elements) if (ts.isIdentifier(el.name)) scope.params.add(el.name.text)
      if (ts.isIdentifier(node.name)) scope.params.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return scope
}

/** The declaration of `name` that is closest to `at` (the innermost one whose block contains it). */
function nearestFn(scope: Scope, name: string, at: number): FnNode | null {
  const candidates = (scope.functions.get(name) ?? []).filter((fn) => {
    const block = fn.parent?.parent ?? fn.parent
    return !block || (block.pos <= at && at <= block.end) || fn.getSourceFile() === block
  })
  return candidates.sort((a, b) => b.pos - a.pos)[0] ?? scope.functions.get(name)?.[0] ?? null
}

function stringArg(sf: ts.SourceFile, node?: ts.Expression): string {
  if (!node) return 'an address'
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isTemplateExpression(node)) return node.getText(sf).slice(1, -1).replace(/\$\{[^}]*\}/g, '…')
  return 'an address worked out in the code'
}

function methodOf(sf: ts.SourceFile, opts?: ts.Expression): string {
  if (opts && ts.isObjectLiteralExpression(opts)) {
    for (const p of opts.properties) {
      if (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'method' && ts.isStringLiteralLike(p.initializer)) return p.initializer.text.toUpperCase()
    }
  }
  return 'GET'
}

/** "your server at /api/orders", or "api.stripe.com, a service outside your app". */
export function whereFor(url: string): string {
  const m = /^https?:\/\/([^/]+)/.exec(url)
  if (m) return `${m[1]}, a service outside your app`
  return url.startsWith('/') || url.startsWith('.') ? `your server at ${url}` : 'a server'
}

function networkText(method: string, url: string, depth: number): string {
  const who = depth ? 'That' : 'It'
  return method === 'GET' ? `${who} asks a server for data: GET ${url}` : `${who} sends data to a server: ${method} ${url}`
}

const DB_WORDS: Record<string, string> = { insert: 'adds a new row to', upsert: 'saves a row in', update: 'changes rows in', delete: 'deletes rows from', select: 'reads rows from' }

interface Ctx {
  root: string
  files: Set<string>
  seen: Set<ts.Node>
}

function stepsOfFunction(ctx: Ctx, file: FileInfo, scope: Scope, fn: ts.Node, depth: number): TraceStep[] {
  const steps: TraceStep[] = []
  const sf = file.sf
  const push = (s: TraceStep) => { if (!steps.some((x) => x.text === s.text)) steps.push(s) }
  const who = depth ? 'That' : 'It'

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const text = callee.getText(sf)
      if (ts.isIdentifier(callee)) {
        const name = callee.text
        if (name === 'fetch') { const url = stringArg(sf, node.arguments[0]); push({ kind: 'network', depth, where: whereFor(url), text: networkText(methodOf(sf, node.arguments[1]), url, depth) }) }
        else if (scope.setters.has(name)) { if (!depth) push({ kind: 'state', depth, text: `It updates what you see on screen by changing "${scope.setters.get(name)}".` }) }
        else if (/^(alert|confirm|prompt)$/.test(name)) push({ kind: 'popup', depth, text: `${who} shows a pop-up message.` })
        else if (name === 'navigate') push({ kind: 'navigate', depth, text: `${who} takes you to another page: ${stringArg(sf, node.arguments[0])}` })
        else if (scope.imports.has(name)) {
          const imp = scope.imports.get(name)!
          const target = resolveModule(ctx.root, file.abs, imp.spec)
          if (target) {
            const info = readSource(ctx.root, target)
            const tScope = info && scan(info.sf)
            const exported = info && tScope && findExport(info.sf, tScope, imp.name)
            if (info && tScope && exported) {
              ctx.files.add(info.rel)
              if (!depth) {
                push({ kind: 'call', depth, file: info.rel, line: lineOf(info.sf, exported), text: `It calls ${name} from ${short(info.rel)}, line ${lineOf(info.sf, exported)}.` })
                if (!ctx.seen.has(exported)) { ctx.seen.add(exported); stepsOfFunction(ctx, info, tScope, exported, 1).forEach(push) }
              }
            }
          } else if (!imp.spec.startsWith('.') && !depth) {
            push({ kind: 'package', depth, text: `It uses ${name} from the "${imp.spec}" package.` })
          }
        } else if (scope.params.has(name) && /^on[A-Z]/.test(name)) {
          if (!depth) push({ kind: 'prop', depth, text: `It runs ${name}, a function given to this part by the part of the app around it.` })
        } else if (!depth) {
          const local = nearestFn(scope, name, node.pos)
          if (local && !ctx.seen.has(local)) {
            ctx.seen.add(local)
            push({ kind: 'call', depth, file: file.rel, line: lineOf(sf, local), text: `It runs ${name} (${short(file.rel)}, line ${lineOf(sf, local)}).` })
            stepsOfFunction(ctx, file, scope, local, 1).forEach(push)
          }
        }
      } else if (ts.isPropertyAccessExpression(callee)) {
        const obj = callee.expression.getText(sf)
        const prop = callee.name.text
        if (/^(local|session)Storage$/.test(obj)) {
          const what = stringArg(sf, node.arguments[0])
          const verb = prop === 'setItem' ? 'saves' : prop === 'removeItem' ? 'removes' : 'reads'
          push({ kind: 'storage', depth, where: `this browser's own storage (under "${what}")`, text: `${who} ${verb} "${what}" in this browser's storage.` })
        } else if (/^(axios|api|http|client)$/.test(obj) && /^(get|post|put|patch|delete)$/.test(prop)) {
          const url = stringArg(sf, node.arguments[0])
          push({ kind: 'network', depth, where: whereFor(url), text: networkText(prop.toUpperCase(), url, depth) })
        } else if (prop in DB_WORDS && text.includes('.from(')) {
          const m = /\.from\(\s*['"`]([^'"`]+)['"`]/.exec(text)
          push({ kind: 'database', depth, where: `the "${m?.[1] ?? 'a'}" table in your database`, text: `${who} ${DB_WORDS[prop]} the "${m?.[1] ?? 'a'}" table in your database.` })
        } else if (/^(router|history)$/.test(obj) && /^(push|replace)$/.test(prop)) {
          push({ kind: 'navigate', depth, text: `${who} takes you to another page: ${stringArg(sf, node.arguments[0])}` })
        } else if (prop === 'preventDefault' && !depth) {
          push({ kind: 'prevent', depth, text: 'It stops the browser from doing its usual thing (like reloading the page when a form is sent).' })
        } else if (obj === 'props' && /^on[A-Z]/.test(prop) && !depth) {
          push({ kind: 'prop', depth, text: `It runs ${prop}, a function given to this part by the part of the app around it.` })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  const body = (fn as any).body ?? fn
  visit(body)
  return steps
}

function findExport(sf: ts.SourceFile, scope: Scope, name: string): FnNode | null {
  let found: FnNode | null = null
  sf.forEachChild((node) => {
    if (found) return
    if (name === 'default') {
      if (ts.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) found = node
      if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) found = scope.functions.get(node.expression.text)?.[0] ?? null
    }
  })
  return found ?? (name === 'default' ? null : scope.functions.get(name)?.[0] ?? null)
}

function findElement(sf: ts.SourceFile, line: number, column: number): ts.JsxOpeningElement | ts.JsxSelfClosingElement | null {
  let found: ts.JsxOpeningElement | ts.JsxSelfClosingElement | null = null
  const visit = (node: ts.Node) => {
    if (found) return
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const p = sf.getLineAndCharacterOfPosition(node.getStart(sf))
      if (p.line + 1 === line && p.character + 1 === column) { found = node; return }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/** Trace what runs for the element at "src/App.tsx:20:5". Returns null when the location can't be read. */
export function traceElement(root: string, loc: string): TraceResult | null {
  const parsed = parseLoc(loc)
  if (!parsed) return null
  const abs = safeProjectPath(root, parsed.file)
  if (!abs) return null
  const file = readSource(root, abs)
  if (!file) return null
  const el = findElement(file.sf, parsed.line, parsed.column)
  if (!el) return null
  const scope = scan(file.sf)
  const ctx: Ctx = { root, files: new Set([file.rel]), seen: new Set() }
  const handlers: HandlerTrace[] = []

  for (const attr of el.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) continue
    const name = attr.name.getText(file.sf)
    if (!/^on[A-Z]/.test(name)) continue
    const expr = attr.initializer.expression
    const event = EVENTS[name] ?? `When the "${name.slice(2).toLowerCase()}" event happens`
    let steps: TraceStep[] = []
    if (ts.isIdentifier(expr)) {
      if (scope.params.has(expr.text) && !scope.functions.has(expr.text)) {
        steps = [{ kind: 'prop', depth: 0, text: `It runs ${expr.text}, a function given to this part by the part of the app around it.` }]
      } else {
        const fn = nearestFn(scope, expr.text, attr.pos)
        if (fn) {
          ctx.seen.add(fn)
          steps = [{ kind: 'run', depth: 0, file: file.rel, line: lineOf(file.sf, fn), text: `Your app runs ${expr.text} (${short(file.rel)}, line ${lineOf(file.sf, fn)}).` },
            ...stepsOfFunction(ctx, file, scope, fn, 0)]
        } else if (scope.imports.has(expr.text)) {
          const imp = scope.imports.get(expr.text)!
          const target = resolveModule(root, file.abs, imp.spec)
          const info = target ? readSource(root, target) : null
          const tScope = info ? scan(info.sf) : null
          const exported = info && tScope ? findExport(info.sf, tScope, imp.name) : null
          if (info && tScope && exported) {
            ctx.files.add(info.rel)
            ctx.seen.add(exported)
            steps = [{ kind: 'run', depth: 0, file: info.rel, line: lineOf(info.sf, exported), text: `Your app runs ${expr.text} (${short(info.rel)}, line ${lineOf(info.sf, exported)}).` },
              ...stepsOfFunction(ctx, info, tScope, exported, 0)]
          }
        }
      }
    } else if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      steps = [{ kind: 'run', depth: 0, file: file.rel, line: lineOf(file.sf, expr), text: `Your app runs a small function written right here (${short(file.rel)}, line ${lineOf(file.sf, expr)}).` },
        ...stepsOfFunction(ctx, file, scope, expr, 0)]
    } else if (ts.isPropertyAccessExpression(expr) && /^on[A-Z]/.test(expr.name.text)) {
      steps = [{ kind: 'prop', depth: 0, text: `It runs ${expr.name.text}, a function given to this part by the part of the app around it.` }]
    }
    if (steps.length) handlers.push({ event, steps })
  }
  return { file: file.rel, line: parsed.line, handlers, files: [...ctx.files] }
}

/** One short line per element for the page tour: the most telling thing it does. */
export function tourLine(root: string, loc: string): string | null {
  const t = traceElement(root, loc)
  if (!t) return null
  if (!t.handlers.length) return 'Nothing runs when you use it.'
  const steps = t.handlers.flatMap((h) => h.steps)
  const pick = steps.find((s) => ['network', 'database', 'navigate', 'storage'].includes(s.kind))
    ?? steps.find((s) => s.kind === 'state' || s.kind === 'prop' || s.kind === 'call' || s.kind === 'popup')
    ?? steps[0]
  const text = pick.text.replace(/^(It|That) /, '')
  return `${t.handlers[0].event}, it ${text.charAt(0).toLowerCase()}${text.slice(1)}`.replace(/it your app runs/, 'your app runs')
}
