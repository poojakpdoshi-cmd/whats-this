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
  /** The function this step runs, shown with its file and line in the card's small print. */
  fn?: string
  /** For screen changes: which piece of state changes. */
  state?: string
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
  onCheckedChange: 'When you switch it on or off', onValueChange: 'When you pick a value', onOpenChange: 'When it opens or closes',
  onSelect: 'When you pick it', onPointerDown: 'When you press it', onMouseDown: 'When you press it',
}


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

interface HookRef {
  /** The hook it came from, like useCart, useContext or useCartStore. */
  hook: string
  /** The name inside the hook, like addItem. Empty for the whole object. */
  prop: string
  /** First argument, for useContext(CartContext). */
  arg?: string
}

interface Scope {
  functions: Map<string, FnNode[]>
  imports: Map<string, { spec: string; name: string }>
  setters: Map<string, string>
  params: Set<string>
  /** Functions that come out of hooks: const { addItem } = useCart() */
  hooks: Map<string, HookRef>
  /** Whole objects from hooks: const cart = useCart(), then cart.add() */
  hookObjects: Map<string, HookRef>
}

const BUILTIN_HOOKS = /^use(State|Reducer|Ref|Memo|Callback|Effect|LayoutEffect|Id|Transition|DeferredValue|Navigate|Params|Location|SearchParams)$/

function scan(sf: ts.SourceFile): Scope {
  const scope: Scope = { functions: new Map(), imports: new Map(), setters: new Map(), params: new Set(), hooks: new Map(), hookObjects: new Map() }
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
    // const save = useCallback(async () => { ... }, [])
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer) &&
        /^(React\.)?use(Callback|Memo)$/.test(node.initializer.expression.getText(sf))) {
      const fn = node.initializer.arguments[0]
      if (fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) addFn(node.name.text, fn)
    }
    // Functions from your own hooks, stores and contexts.
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression)) {
      const hook = node.initializer.expression.text
      if (/^use[A-Z]/.test(hook) && !BUILTIN_HOOKS.test(hook)) {
        const first = node.initializer.arguments[0]
        const arg = first && ts.isIdentifier(first) ? first.text : undefined
        if (ts.isObjectBindingPattern(node.name)) {
          for (const el of node.name.elements) {
            if (ts.isIdentifier(el.name)) scope.hooks.set(el.name.text, { hook, prop: (el.propertyName ?? el.name).getText(sf), arg })
          }
        } else if (ts.isIdentifier(node.name)) {
          // const addItem = useCartStore((s) => s.addItem)
          if (first && (ts.isArrowFunction(first) || ts.isFunctionExpression(first)) && ts.isPropertyAccessExpression(first.body)) {
            scope.hooks.set(node.name.text, { hook, prop: first.body.name.text, arg })
          } else scope.hookObjects.set(node.name.text, { hook, prop: '', arg })
        }
      }
    }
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

/**
 * What a person would *see* when a piece of state changes, guessed from its name.
 * "open" -> something opens or closes; "paying" -> a busy label; "items" -> a list changes.
 */
export function stateText(name: string, who = 'It'): string {
  const n = name.toLowerCase()
  if (/open|show|visible|expanded|collapsed|modal|dialog|menu|drawer|popup|toggle/.test(n)) return `${who} opens or closes something on the page, like a pop-up or a menu ("${name}").`
  if (/load|pending|paying|submitting|saving|sending|busy|fetching|working/.test(n)) return `${who} shows that it's working, like a "Loading..." label ("${name}").`
  if (/error|fail|invalid/.test(n)) return `${who} shows or clears an error message ("${name}").`
  if (/done|success|sent|submitted|saved|complete|thank/.test(n)) return `${who} shows that it worked, like a thank-you message ("${name}").`
  if (/^(text|email|value|input|query|search|name|password|message|title|note|draft)/.test(n) || /^new[A-Z]/.test(name)) return `${who} keeps what you typed ("${name}").`
  if (/count|total|qty|quantity|amount|score|page|step|index/.test(n)) return `${who} changes a number shown on the page ("${name}").`
  if (/^(is|has|show|can|should)[A-Z_]/.test(name) || /enabled$|active$|mode$/.test(n)) return `${who} turns "${name}" on or off, and the page updates to match.`
  if (/(list|items|data|cart|results)$/.test(n) || (/[a-z][^su]s$/.test(n) && !/(progress|status|address|focus|access|class|bonus|canvas)$/.test(n))) return `${who} changes the "${name}" list you see on the page.`
  return `${who} changes "${name}", and the page updates to match.`
}

const UI_PARTS: [RegExp, string][] = [
  [/^(Alert)?Dialog/, 'a pop-up window'],
  [/^Sheet|^Drawer/, 'a side panel'],
  [/^Popover/, 'a small pop-up'],
  [/^(DropdownMenu|Menubar|ContextMenu|Select|NavigationMenu)/, 'a menu'],
  [/^(Accordion|Collapsible)/, 'a section that shows or hides more'],
]

const PROP_TEXT = (name: string) => `It lets the part of the app around it decide what happens ("${name}").`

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
  // One line per thing: the same screen change done by a called function isn't repeated.
  const push = (s: TraceStep) => {
    if (steps.some((x) => x.text === s.text || (s.state && x.state === s.state))) return
    steps.push(s)
  }
  const who = depth ? 'That' : 'It'

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const text = callee.getText(sf)
      if (ts.isIdentifier(callee)) {
        const name = callee.text
        if (name === 'fetch') { const url = stringArg(sf, node.arguments[0]); push({ kind: 'network', depth, where: whereFor(url), text: networkText(methodOf(sf, node.arguments[1]), url, depth) }) }
        else if (name === 'toast') push({ kind: 'popup', depth, text: `${who} shows a short message on the screen (a "toast").` })
        else if (name === 'setTheme') push({ kind: 'state', depth, state: 'theme', text: `${who} switches the color theme (light or dark).` })
        else if (scope.setters.has(name)) push({ kind: 'state', depth, state: scope.setters.get(name), text: stateText(scope.setters.get(name)!, who) })
        else if (name === 'set' && scope.params.has('set')) push({ kind: 'state', depth, text: `${who} updates data shared across your app, so every part of the page that shows it changes too.` })
        else if (scope.hooks.has(name) && !depth) {
          const ref = scope.hooks.get(name)!
          const r = resolveHook(ctx, file, scope, ref, ref.prop)
          const pkg = scope.imports.get(ref.hook)?.spec
          if (!r && pkg && !pkg.startsWith('.') && !pkg.startsWith('@/') && !pkg.startsWith('~/')) {
            push({ kind: 'package', depth, text: `It runs "${name}" from the "${pkg}" package.` })
          }
          if (r && !ctx.seen.has(r.fn)) {
            ctx.seen.add(r.fn); ctx.files.add(r.info.rel)
            push({ kind: 'call', depth, fn: name, file: r.info.rel, line: lineOf(r.info.sf, r.fn), text: `It runs "${name}", code that other parts of your app share.` })
            stepsOfFunction(ctx, r.info, r.scope, r.fn, 1).forEach(push)
          }
        }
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
                push({ kind: 'call', depth, fn: name, file: info.rel, line: lineOf(info.sf, exported), text: `It runs "${name}" from another file (${info.rel.split('/').pop()}).` })
                if (!ctx.seen.has(exported)) { ctx.seen.add(exported); stepsOfFunction(ctx, info, tScope, exported, 1).forEach(push) }
              }
            }
          } else if (!imp.spec.startsWith('.') && !depth) {
            push({ kind: 'package', depth, text: `It uses ${name} from the "${imp.spec}" package.` })
          }
        } else if (scope.params.has(name) && /^on[A-Z]/.test(name)) {
          if (!depth) push({ kind: 'prop', depth, text: PROP_TEXT(name) })
        } else if (!depth) {
          const local = nearestFn(scope, name, node.pos)
          if (local && !ctx.seen.has(local)) {
            ctx.seen.add(local)
            push({ kind: 'call', depth, fn: name, file: file.rel, line: lineOf(sf, local), text: `It runs "${name}".` })
            stepsOfFunction(ctx, file, scope, local, 1).forEach(push)
          }
        }
      } else if (ts.isPropertyAccessExpression(callee)) {
        const obj = callee.expression.getText(sf)
        const prop = callee.name.text
        if (obj === 'toast' && /^(success|error|info|warning|message|loading|promise)$/.test(prop)) {
          push({ kind: 'popup', depth, text: `${who} shows a short message on the screen (a "toast").` })
        } else if (scope.hookObjects.has(obj) && !depth) {
          const ref = scope.hookObjects.get(obj)!
          const r = resolveHook(ctx, file, scope, ref, prop)
          if (r && !ctx.seen.has(r.fn)) {
            ctx.seen.add(r.fn); ctx.files.add(r.info.rel)
            push({ kind: 'call', depth, fn: `${obj}.${prop}`, file: r.info.rel, line: lineOf(r.info.sf, r.fn), text: `It runs "${obj}.${prop}", code that other parts of your app share.` })
            stepsOfFunction(ctx, r.info, r.scope, r.fn, 1).forEach(push)
          }
        } else if (/^(local|session)Storage$/.test(obj)) {
          const what = stringArg(sf, node.arguments[0])
          const verb = prop === 'setItem' ? 'saves' : prop === 'removeItem' ? 'removes' : 'reads'
          const prep = verb === 'removes' ? 'from' : 'in'
          push({ kind: 'storage', depth, where: verb === 'saves' ? `this browser's own storage (under "${what}")` : undefined, text: `${who} ${verb} "${what}" ${prep} this browser's storage.` })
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
          push({ kind: 'prop', depth, text: PROP_TEXT(prop) })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  const body = (fn as any).body ?? fn
  visit(body)
  return steps
}

/** Any function called `name` in a file: a declaration, a const, an object property or a method. */
function findNamedFunction(sf: ts.SourceFile, name: string): FnNode | null {
  let found: FnNode | null = null
  const isFn = (n?: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n))
  const visit = (node: ts.Node) => {
    if (found) return
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      if (isFn(node.initializer)) found = node.initializer
      else if (node.initializer && ts.isCallExpression(node.initializer) && isFn(node.initializer.arguments[0])) found = node.initializer.arguments[0] as FnNode
    } else if (ts.isPropertyAssignment(node) && node.name.getText(sf) === name && isFn(node.initializer)) found = node.initializer
    else if (ts.isMethodDeclaration(node) && node.name.getText(sf) === name) found = node
    if (!found) ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

interface Resolved {
  info: FileInfo
  scope: Scope
  fn: FnNode
}

/** Follows addItem from `const { addItem } = useCart()` into the file that defines it. */
function resolveHook(ctx: Ctx, file: FileInfo, scope: Scope, ref: HookRef, prop: string): Resolved | null {
  const source = ref.hook === 'useContext' && ref.arg ? ref.arg : ref.hook
  let info: FileInfo | null = null
  const imp = scope.imports.get(source)
  if (imp) {
    const target = resolveModule(ctx.root, file.abs, imp.spec)
    info = target ? readSource(ctx.root, target) : null
  } else if (scope.functions.has(source) || file.sf.text.includes(source)) {
    info = file
  }
  // Follow re-exports like components/ui/use-toast.ts -> hooks/use-toast.ts (two hops at most).
  for (let hop = 0; info && hop < 3; hop++) {
    const fn = findNamedFunction(info.sf, prop)
    if (fn) return { info, scope: info === file ? scope : scan(info.sf), fn }
    const next = scan(info.sf).imports.get(prop) ?? scan(info.sf).imports.get(source)
    const target = next ? resolveModule(ctx.root, info.abs, next.spec) : null
    info = target ? readSource(ctx.root, target) : null
  }
  return null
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

  const stepsFor = (expr: ts.Expression, at: number): TraceStep[] => {
    if (ts.isIdentifier(expr)) {
      if (scope.hooks.has(expr.text)) {
        const ref = scope.hooks.get(expr.text)!
        const r = resolveHook(ctx, file, scope, ref, ref.prop)
        if (!r) return []
        ctx.seen.add(r.fn); ctx.files.add(r.info.rel)
        return [{ kind: 'run', depth: 0, fn: expr.text, file: r.info.rel, line: lineOf(r.info.sf, r.fn), text: `Your app runs "${expr.text}", code that other parts of your app share.` },
          ...stepsOfFunction(ctx, r.info, r.scope, r.fn, 0)]
      }
      if (scope.params.has(expr.text) && !scope.functions.has(expr.text)) {
        return [{ kind: 'prop', depth: 0, text: PROP_TEXT(expr.text) }]
      }
      const fn = nearestFn(scope, expr.text, at)
      if (fn) {
        ctx.seen.add(fn)
        return [{ kind: 'run', depth: 0, fn: expr.text, file: file.rel, line: lineOf(file.sf, fn), text: `Your app runs "${expr.text}".` },
          ...stepsOfFunction(ctx, file, scope, fn, 0)]
      }
      if (scope.imports.has(expr.text)) {
        const imp = scope.imports.get(expr.text)!
        const target = resolveModule(root, file.abs, imp.spec)
        const info = target ? readSource(root, target) : null
        const tScope = info ? scan(info.sf) : null
        const exported = info && tScope ? findExport(info.sf, tScope, imp.name) : null
        if (info && tScope && exported) {
          ctx.files.add(info.rel)
          ctx.seen.add(exported)
          return [{ kind: 'run', depth: 0, fn: expr.text, file: info.rel, line: lineOf(info.sf, exported), text: `Your app runs "${expr.text}" from another file (${info.rel.split('/').pop()}).` },
            ...stepsOfFunction(ctx, info, tScope, exported, 0)]
        }
      }
      return []
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      return [{ kind: 'run', depth: 0, fn: 'the code written on it', file: file.rel, line: lineOf(file.sf, expr), text: 'Your app runs a few lines written right on it.' },
        ...stepsOfFunction(ctx, file, scope, expr, 0)]
    }
    if (ts.isPropertyAccessExpression(expr) && /^on[A-Z]/.test(expr.name.text)) {
      return [{ kind: 'prop', depth: 0, text: PROP_TEXT(expr.name.text) }]
    }
    // onClick={select(item)}: a function that makes the real handler. Describe the function it calls.
    if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) return stepsFor(expr.expression, at)
    return []
  }

  const attrValue = (element: ts.JsxOpeningElement | ts.JsxSelfClosingElement, name: string): ts.JsxAttribute | undefined =>
    element.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(file.sf) === name)
  const literal = (a?: ts.JsxAttribute): string | null => {
    if (!a?.initializer) return null
    if (ts.isStringLiteral(a.initializer)) return a.initializer.text
    if (ts.isJsxExpression(a.initializer) && a.initializer.expression && ts.isStringLiteralLike(a.initializer.expression)) return a.initializer.expression.text
    return null
  }

  for (const attr of el.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) continue
    const name = attr.name.getText(file.sf)
    if (!/^on[A-Z]/.test(name)) continue
    const event = EVENTS[name] ?? `When the "${name.slice(2).toLowerCase()}" event happens`
    let steps = stepsFor(attr.initializer.expression, attr.pos)
    // Keep the card readable: six steps, then a count of the rest.
    if (steps.length > 7) steps = [...steps.slice(0, 6), { kind: 'call', depth: 0, text: `It also does ${steps.length - 6} more small things (see the code).` }]
    if (steps.length) handlers.push({ event, steps })
  }

  const tag = el.tagName.getText(file.sf)
  if (!handlers.length) {
    // Links: <Link to="/cart">, <NavLink>, <a href>.
    const to = literal(attrValue(el, 'to')) ?? literal(attrValue(el, 'href'))
    if (to && /^(a|Link|NavLink)$|Link$/.test(tag)) {
      const outside = /^https?:\/\//.test(to)
      handlers.push({ event: 'When you click it', steps: [{ kind: 'navigate', depth: 0, where: outside ? whereFor(to) : undefined, text: outside ? `It opens another website: ${to}` : `It takes you to another page: ${to}` }] })
    }
  }
  if (!handlers.length) {
    // shadcn/Radix: <DialogTrigger asChild><Button>…</Button></DialogTrigger> opens a pop-up with no onClick of yours.
    let node: ts.Node | undefined = el
    for (let hop = 0; node && hop < 3 && !handlers.length; hop++) {
      const opening = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node : ts.isJsxElement(node) ? node.openingElement : null
      const name = opening ? opening.tagName.getText(file.sf).split('.').pop()! : ''
      const m = /^(\w*?)(Trigger|Close)$/.exec(name)
      if (m && opening) {
        const what = UI_PARTS.find(([re]) => re.test(m[1] || opening.tagName.getText(file.sf)))?.[1] ?? 'a pop-up'
        const text = m[2] === 'Close' ? `It closes ${what}.` : m[1] === 'Tabs' ? 'It switches to another tab.' : m[1] === 'Tooltip' ? 'It shows a small tip.' : `It opens ${what}.`
        handlers.push({ event: 'When you click it', steps: [{ kind: 'state', depth: 0, text }] })
      }
      node = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node.parent?.parent : node.parent
    }
  }
  if (!handlers.length && /^(button|Button)$/.test(tag) && !/^(button|reset)$/.test(literal(attrValue(el, 'type')) ?? '')) {
    // A button inside a form sends the form: show what the form does.
    let up: ts.Node | undefined = el.parent
    while (up && !ts.isSourceFile(up)) {
      if (ts.isJsxElement(up) && /^(form|Form)$/.test(up.openingElement.tagName.getText(file.sf))) {
        const submit = attrValue(up.openingElement, 'onSubmit')
        if (submit?.initializer && ts.isJsxExpression(submit.initializer) && submit.initializer.expression) {
          const steps = stepsFor(submit.initializer.expression, submit.pos)
          if (steps.length) handlers.push({ event: 'When you click it, it sends the form', steps })
        }
        break
      }
      up = up.parent
    }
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
    ?? steps.find((s) => s.kind === 'state' || s.kind === 'popup')
    ?? steps.find((s) => s.kind === 'prop' || s.kind === 'call')
    ?? steps[0]
  const text = pick.text.replace(/^(It|That) /, '')
  return `${t.handlers[0].event}, it ${text.charAt(0).toLowerCase()}${text.slice(1)}`.replace(/it your app runs/, 'your app runs')
}
