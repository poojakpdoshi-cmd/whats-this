/**
 * Finds what runs when you click an element, by reading the source code
 * (no model, no running the app). One hop deep: the handler, plus what the
 * functions it calls do with the network, storage or page address.
 */
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
import { parseLoc, shortFile } from './loc.js'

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
  /** True when this runs on your server (server actions, API routes), not in the browser. */
  server?: boolean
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
  /** For forms: whether a button in it turns itself off while the form is being sent. */
  guarded?: boolean
  /** Where what it shows comes from: work done before or as this part appears, not when you use it. */
  before?: HandlerTrace[]
  /** An error on the server shows Next.js's error screen, not silence. */
  errorScreen?: boolean
}

const SOURCE_EXT = ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.mts']
const EVENTS: Record<string, string> = {
  onClick: 'When you click it', onSubmit: 'When you submit it', onChange: 'When you change it',
  onInput: 'When you type in it', onKeyDown: 'When you press a key in it', onBlur: 'When you leave it',
  onFocus: 'When you select it', onDoubleClick: 'When you double-click it',
  onCheckedChange: 'When you switch it on or off', onValueChange: 'When you pick a value', onOpenChange: 'When it opens or closes',
  onSelect: 'When you pick it', onPointerDown: 'When you press it', onMouseDown: 'When you press it',
}


export interface FileInfo {
  rel: string
  abs: string
  sf: ts.SourceFile
}

const MAX_FILE_BYTES = 1_000_000
const cache = new Map<string, { mtimeMs: number; info: FileInfo }>()

export function readSource(root: string, abs: string): FileInfo | null {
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

const isAlias = (spec: string) => spec.startsWith('@/') || spec.startsWith('~/')

const ownNames = new Map<string, { at: number; base: string | null; paths: [string, string[]][] }>()
/** "baseUrl" and "paths" in tsconfig: components/Footer or @app/Footer can be a file of yours. */
function ownFolders(root: string, spec: string): string[] {
  let own = ownNames.get(root)
  if (!own || Date.now() - own.at > 3000) {
    own = { at: Date.now(), base: null, paths: [] }
    for (const f of ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json']) {
      const file = path.join(root, f)
      if (!fs.existsSync(file)) continue
      const o = ts.parseConfigFileTextToJson(file, fs.readFileSync(file, 'utf8')).config?.compilerOptions ?? {}
      if (typeof o.baseUrl === 'string') own.base ??= path.resolve(root, o.baseUrl)
      for (const [k, v] of Object.entries(o.paths ?? {})) if (Array.isArray(v)) own.paths.push([k, v.filter((x): x is string => typeof x === 'string').map((x) => path.resolve(root, o.baseUrl ?? '.', x))])
    }
    ownNames.set(root, own)
  }
  const named = own.paths.flatMap(([k, to]) => (k.endsWith('*') ? (spec.startsWith(k.slice(0, -1)) ? to.map((t) => t.replace('*', spec.slice(k.length - 1))) : []) : k === spec ? to : []))
  return named.length ? named : own.base ? [path.join(own.base, spec)] : []
}

export function resolveModule(root: string, fromAbs: string, spec: string): string | null {
  let bases: string[]
  if (spec.startsWith('.')) bases = [path.resolve(path.dirname(fromAbs), spec)]
  // Vite apps point @/ at src/. Next.js apps point it at src/ or at the main folder.
  else if (isAlias(spec)) bases = [path.resolve(root, 'src', spec.slice(2)), path.resolve(root, spec.slice(2)), ...ownFolders(root, spec)]
  else bases = ownFolders(root, spec)
  if (!bases.length) return null
  // './app.js' in TypeScript often means app.ts.
  bases = bases.flatMap((b) => (/\.[cm]?jsx?$/.test(b) ? [b, b.replace(/\.[cm]?jsx?$/, '')] : [b]))
  const tries = bases.flatMap((base) => [base, ...SOURCE_EXT.map((e) => base + e), ...SOURCE_EXT.map((e) => path.join(base, 'index' + e))])
  for (const t of tries) {
    if (fs.existsSync(t) && fs.statSync(t).isFile()) return safeProjectPath(root, path.relative(root, t))
  }
  return null
}

export const lineOf = (sf: ts.SourceFile, node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

type FnNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration

interface HookRef {
  /** The hook it came from, like useCart, useContext or useCartStore. */
  hook: string
  /** The name inside the hook, like addItem. Empty for the whole object. */
  prop: string
  /** First argument, for useContext(CartContext). */
  arg?: string
}

export interface Scope {
  functions: Map<string, FnNode[]>
  imports: Map<string, { spec: string; name: string }>
  setters: Map<string, string>
  /** State that starts as a number: useState(0) */
  numbers: Set<string>
  /** Another name for a function: useActionState(save) gives formAction, save.bind(null, id) gives saveThis. */
  aliases: Map<string, ts.Expression>
  params: Set<string>
  /** Functions that come out of hooks: const { addItem } = useCart() */
  hooks: Map<string, HookRef>
  /** Whole objects from hooks: const cart = useCart(), then cart.add() */
  hookObjects: Map<string, HookRef>
}

const BUILTIN_HOOKS = /^use(State|Reducer|Ref|Memo|Callback|Effect|LayoutEffect|Id|Transition|DeferredValue|Navigate|Params|Location|SearchParams)$/

/** save.bind(null, id) -> save */
function boundFunction(node: ts.Expression): ts.Expression | null {
  return ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'bind' ? node.expression.expression : null
}

const startsWithDirective = (statements: ts.NodeArray<ts.Statement> | undefined, text: string) => {
  for (const st of statements ?? []) {
    if (!ts.isExpressionStatement(st) || !ts.isStringLiteral(st.expression)) return false
    if (st.expression.text === text) return true
  }
  return false
}

/** A "server action": marked "use server" at the top of its file or of the function itself. */
function isServerAction(fn: ts.Node): boolean {
  const body = (fn as any).body as ts.Node | undefined
  return startsWithDirective(fn.getSourceFile().statements, 'use server') || (!!body && ts.isBlock(body) && startsWithDirective(body.statements, 'use server'))
}

export function scan(sf: ts.SourceFile): Scope {
  const scope: Scope = { functions: new Map(), imports: new Map(), setters: new Map(), numbers: new Set(), aliases: new Map(), params: new Set(), hooks: new Map(), hookObjects: new Map() }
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
        const name = value && ts.isBindingElement(value) && ts.isIdentifier(value.name) ? value.name.text : 'a value'
        scope.setters.set(setter.name.text, name)
        const start = node.initializer.arguments[0]
        if (start && ts.isNumericLiteral(start)) scope.numbers.add(name)
      }
    }
    // const [state, formAction, pending] = useActionState(save, null)
    if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer && ts.isCallExpression(node.initializer) &&
        /^(React\.)?use(ActionState|FormState)$/.test(node.initializer.expression.getText(sf))) {
      const action = node.name.elements[1]
      if (action && ts.isBindingElement(action) && ts.isIdentifier(action.name) && node.initializer.arguments[0]) scope.aliases.set(action.name.text, node.initializer.arguments[0])
    }
    // const saveThis = save.bind(null, id)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const base = boundFunction(node.initializer)
      if (base) scope.aliases.set(node.name.text, base)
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

export function stringArg(sf: ts.SourceFile, node?: ts.Expression): string {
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
export function stateText(name: string, who = 'It', isNumber = false): string {
  const n = name.toLowerCase()
  if (/open|show|visible|expanded|collapsed|modal|dialog|menu|drawer|popup|toggle/.test(n)) return `${who} opens or closes something on the page, like a pop-up or a menu ("${name}").`
  if (/load|pending|paying|submitting|saving|sending|busy|fetching|working/.test(n)) return `${who} shows that it's working, like a "Loading..." label ("${name}").`
  if (/error|fail|invalid/.test(n)) return `${who} shows or clears an error message ("${name}").`
  if (/done|success|sent|submitted|saved|complete|thank/.test(n)) return `${who} shows that it worked, like a thank-you message ("${name}").`
  if (/^(text|email|value|input|query|search|name|password|message|title|note|draft)/.test(n) || /^new[A-Z]/.test(name)) return `${who} keeps what you typed ("${name}").`
  if (/count|total|qty|quantity|amount|score|page|step|index/.test(n)) return `${who} changes a number shown on the page ("${name}").`
  if (/^(is|has|show|can|should)[A-Z_]/.test(name) || /enabled$|active$|mode$/.test(n)) return `${who} turns "${name}" on or off, and the page updates to match.`
  // "likes" is a list, unless it starts as a number: useState(0)
  if (/(list|items|data|cart|results)$/.test(n) || (/[a-z][^su]s$/.test(n) && !/(progress|status|address|focus|access|class|bonus|canvas)$/.test(n))) return isNumber ? `${who} changes a number shown on the page ("${name}").` : `${who} changes the "${name}" list you see on the page.`
  return `${who} changes "${name}", and the page updates to match.`
}

const UI_PARTS: [RegExp, string][] = [
  [/^(Alert)?Dialog/, 'a pop-up window'],
  [/^Sheet|^Drawer/, 'a side panel'],
  [/^Popover/, 'a small pop-up'],
  [/^(DropdownMenu|Menubar|ContextMenu|Select|NavigationMenu)/, 'a menu'],
  [/^(Accordion|Collapsible)/, 'a section that shows or hides more'],
]

const serverWhere = (name: string) => `your server (the code called "${name}")`
const PROP_TEXT = (name: string) => `It lets the part of the app around it decide what happens ("${name}").`

function networkText(method: string, url: string, depth: number, server = false): string {
  if (server) return method === 'GET' ? `Your server asks another server for data: GET ${url}` : `Your server sends data to another server: ${method} ${url}`
  const who = depth ? 'That' : 'It'
  return method === 'GET' ? `${who} asks a server for data: GET ${url}` : `${who} sends data to a server: ${method} ${url}`
}

const DB_WORDS: Record<string, string> = { insert: 'adds a new row to', upsert: 'saves a row in', update: 'changes rows in', delete: 'deletes rows from', select: 'reads rows from' }

// Prisma's names for the same things: prisma.order.create(...)
const PRISMA_WORDS: Record<string, string> = {
  create: 'adds a new row to', createMany: 'adds new rows to', upsert: 'saves a row in', update: 'changes a row in', updateMany: 'changes rows in',
  delete: 'deletes a row from', deleteMany: 'deletes rows from', findMany: 'reads rows from', findUnique: 'reads a row from', findFirst: 'reads a row from', count: 'counts the rows in',
}
const SQL = /^\s*(insert\s+into|update|delete\s+from|select\b[\s\S]*?\bfrom)\s+["'`]?([\w.]+)/i
const SQL_WORDS: Record<string, string> = { insert: DB_WORDS.insert, update: DB_WORDS.update, delete: DB_WORDS.delete, select: DB_WORDS.select }

/** Database work done with Prisma, Drizzle or SQL: which table, and what happens to it. */
function databaseWork(sf: ts.SourceFile, node: ts.Node): { table: string; words: string } | null {
  let sql = ''
  if (ts.isTaggedTemplateExpression(node) && /(^|\.)sql$/.test(node.tag.getText(sf))) sql = node.template.getText(sf).slice(1, -1)
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const { expression: obj, name } = node.expression
    const arg = node.arguments[0]
    if (/^(query|execute|run|prepare)$/.test(name.text) && arg && (ts.isStringLiteralLike(arg) || ts.isTemplateExpression(arg))) sql = arg.getText(sf).slice(1, -1)
    if (ts.isPropertyAccessExpression(obj) && /^(prisma|db|database|tx)$/.test(obj.expression.getText(sf)) && Object.hasOwn(PRISMA_WORDS, name.text)) {
      return { table: obj.name.text, words: PRISMA_WORDS[name.text] }
    }
    if (/^(db|database|tx)$/.test(obj.getText(sf)) && /^(insert|update|delete)$/.test(name.text) && arg && ts.isIdentifier(arg)) return { table: arg.text, words: DB_WORDS[name.text] }
    if (name.text === 'from' && /^(db|database|tx)\s*\.select/.test(obj.getText(sf)) && arg && ts.isIdentifier(arg)) return { table: arg.text, words: DB_WORDS.select }
  }
  const m = SQL.exec(sql)
  return m ? { table: m[2], words: SQL_WORDS[m[1].toLowerCase().split(/\s/)[0]] } : null
}

/** Next.js helpers that need no line of their own on the card. */
const NEXT_QUIET = /^(next\/|react$|react-dom$)/

/** Finds the file that answers "/api/orders/…" in a Next.js app, and the function in it for this method. */
function resolveRoute(ctx: Ctx, url: string, method: string): Resolved | null {
  if (!url.startsWith('/') || url.startsWith('//')) return null
  const segments = url.split(/[?#]/)[0].split('/').filter(Boolean)
  if (segments.some((s) => s === '..' || s === '.')) return null
  const dirs = (dir: string) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) } catch { return [] } }
  const file = (dir: string, name: string) => SOURCE_EXT.map((e) => path.join(dir, name + e)).find((f) => fs.existsSync(f)) ?? null
  const appRoute = (dir: string, rest: string[]): string | null => {
    const names = dirs(dir)
    const groups = names.filter((n) => /^\(.*\)$/.test(n))
    if (!rest.length) return file(dir, 'route') ?? first(groups, (g) => appRoute(path.join(dir, g), rest)) ?? first(names.filter((n) => n.startsWith('[[...')), (n) => file(path.join(dir, n), 'route'))
    return (names.includes(rest[0]) ? appRoute(path.join(dir, rest[0]), rest.slice(1)) : null)
      ?? first(groups, (g) => appRoute(path.join(dir, g), rest))
      ?? first(names.filter((n) => /^\[[^.[]+\]$/.test(n)), (n) => appRoute(path.join(dir, n), rest.slice(1)))
      ?? first(names.filter((n) => /^\[\[?\.\.\./.test(n)), (n) => file(path.join(dir, n), 'route'))
  }
  const pageRoute = (dir: string, rest: string[]): string | null => {
    if (!rest.length) return file(dir, 'index')
    const last = rest.length === 1
    const names = [rest[0], ...dirs(dir).filter((n) => /^\[[^.]+\]$/.test(n))]
    if (last) {
      const params = (() => { try { return fs.readdirSync(dir) } catch { return [] } })().filter((f) => /^\[[^.]+\]\.[jt]sx?$/.test(f)).map((f) => path.join(dir, f))
      const hit = file(dir, rest[0]) ?? params[0]
      if (hit) return hit
    }
    return first(names, (n) => pageRoute(path.join(dir, n), rest.slice(1)))
  }
  for (const base of ['app', 'src/app', 'pages', 'src/pages']) {
    const inApp = base.endsWith('app')
    if (!inApp && segments[0] !== 'api') continue
    const hit = inApp ? appRoute(path.join(ctx.root, base), segments) : pageRoute(path.join(ctx.root, base), segments)
    const abs = hit && safeProjectPath(ctx.root, path.relative(ctx.root, hit))
    const info = abs ? readSource(ctx.root, abs) : null
    if (!info) continue
    const scope = scan(info.sf)
    const fn = findExport(info.sf, scope, inApp ? method : 'default')
    if (fn) return { info, scope, fn }
  }
  return null
}

function first<T, R>(list: T[], look: (item: T) => R | null): R | null {
  for (const item of list) { const hit = look(item); if (hit) return hit }
  return null
}

interface Ctx {
  root: string
  files: Set<string>
  seen: Set<ts.Node>
}

function stepsOfFunction(ctx: Ctx, file: FileInfo, scope: Scope, fn: ts.Node, depth: number, server = false): TraceStep[] {
  const steps: TraceStep[] = []
  const sf = file.sf
  // One line per thing: the same screen change done by a called function isn't repeated.
  const push = (s: TraceStep) => {
    if (steps.some((x) => x.text === s.text || (s.state && x.state === s.state))) return
    steps.push(server ? { ...s, server } : s)
  }
  const who = server ? 'Your server' : depth ? 'That' : 'It'
  // Code on your server is followed one step further: the real work is often in a helper like lib/db.ts.
  const follow = !depth || (server && depth < 2)
  const network = (method: string, url: string) => {
    push({ kind: 'network', depth, where: server ? undefined : whereFor(url), text: networkText(method, url, depth, server) })
    const route = server ? null : resolveRoute(ctx, url, method)
    if (!route || ctx.seen.has(route.fn)) return
    ctx.seen.add(route.fn); ctx.files.add(route.info.rel)
    push({ kind: 'call', depth: 1, server: true, fn: method, file: route.info.rel, line: lineOf(route.info.sf, route.fn), text: `Your server answers that with the code in ${route.info.rel}.` })
    stepsOfFunction(ctx, route.info, route.scope, route.fn, 1, true).forEach(push)
  }
  const serverAction = (name: string, info: FileInfo, tScope: Scope, action: ts.Node) => {
    ctx.files.add(info.rel)
    if (ctx.seen.has(action)) return
    ctx.seen.add(action)
    push({ kind: 'call', depth, server: true, where: serverWhere(name), fn: name, file: info.rel, line: lineOf(info.sf, action), text: `${depth ? 'That' : 'It'} runs "${name}" on your server.` })
    stepsOfFunction(ctx, info, tScope, action, 1, true).forEach(push)
  }

  const visit = (node: ts.Node) => {
    // setLikes(await like(id)): the waiting happens first, so it comes first on the card too.
    const waits = ts.isCallExpression(node) && node.arguments.some(ts.isAwaitExpression)
    if (waits) ts.forEachChild(node, visit)
    work(node)
    if (!waits) ts.forEachChild(node, visit)
  }
  const work = (node: ts.Node) => {
    const db = databaseWork(sf, node)
    if (db) {
      push({ kind: 'database', depth, where: /^(reads|counts)/.test(db.words) ? undefined : `the "${db.table}" table in your database`, text: `${who} ${db.words} the "${db.table}" table in your database.` })
      return
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const text = callee.getText(sf)
      if (ts.isIdentifier(callee)) {
        const name = callee.text
        if (name === 'fetch') network(methodOf(sf, node.arguments[1]), stringArg(sf, node.arguments[0]))
        else if (/^(redirect|permanentRedirect)$/.test(name) && scope.imports.get(name)?.spec === 'next/navigation') push({ kind: 'navigate', depth, text: `${who} takes you to another page: ${stringArg(sf, node.arguments[0])}` })
        else if (/^(revalidatePath|revalidateTag|updateTag)$/.test(name)) push({ kind: 'state', depth, text: `${who} refreshes ${name === 'revalidatePath' ? `the page ${stringArg(sf, node.arguments[0])}` : 'the pages that use this data'}, so you see the new data.` })
        else if (name === 'toast') push({ kind: 'popup', depth, text: `${who} shows a short message on the screen (a "toast").` })
        else if (name === 'setTheme') push({ kind: 'state', depth, state: 'theme', text: `${who} switches the color theme (light or dark).` })
        else if (scope.setters.has(name)) push({ kind: 'state', depth, state: scope.setters.get(name), text: stateText(scope.setters.get(name)!, who, scope.numbers.has(scope.setters.get(name)!)) })
        else if (name === 'set' && scope.params.has('set')) push({ kind: 'state', depth, text: `${who} updates data shared across your app, so every part of the page that shows it changes too.` })
        else if (scope.hooks.has(name) && !depth) {
          const ref = scope.hooks.get(name)!
          const r = resolveHook(ctx, file, scope, ref, ref.prop)
          const pkg = scope.imports.get(ref.hook)?.spec
          if (!r && pkg && !pkg.startsWith('.') && !isAlias(pkg)) {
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
            if (info && tScope && exported && !server && isServerAction(exported)) serverAction(name, info, tScope, exported)
            else if (info && tScope && exported) {
              ctx.files.add(info.rel)
              if (follow) {
                push({ kind: 'call', depth, fn: name, file: info.rel, line: lineOf(info.sf, exported), text: `It runs "${name}" from another file (${shortFile(info.rel)}).` })
                if (!ctx.seen.has(exported)) { ctx.seen.add(exported); stepsOfFunction(ctx, info, tScope, exported, depth + 1, server).forEach(push) }
              }
            }
          } else if (!imp.spec.startsWith('.') && !isAlias(imp.spec) && !depth && !NEXT_QUIET.test(imp.spec)) {
            push({ kind: 'package', depth, text: `It uses ${name} from the "${imp.spec}" package.` })
          }
        } else if (scope.params.has(name) && /^on[A-Z]/.test(name)) {
          if (!depth) push({ kind: 'prop', depth, text: PROP_TEXT(name) })
        } else if (follow) {
          const local = nearestFn(scope, name, node.pos)
          if (local && !server && isServerAction(local)) serverAction(name, file, scope, local)
          else if (local && !ctx.seen.has(local)) {
            ctx.seen.add(local)
            push({ kind: 'call', depth, fn: name, file: file.rel, line: lineOf(sf, local), text: `It runs "${name}".` })
            stepsOfFunction(ctx, file, scope, local, depth + 1, server).forEach(push)
          }
        }
      } else if (ts.isPropertyAccessExpression(callee)) {
        const obj = callee.expression.getText(sf)
        const prop = callee.name.text
        if (obj === 'toast' && /^(success|error|info|warning|message|loading|promise)$/.test(prop)) {
          push({ kind: 'popup', depth, text: `${who} shows a short message on the screen (a "toast").` })
        } else if (/^(router|history)$/.test(obj) && /^(push|replace|back|refresh)$/.test(prop)) {
          push({ kind: 'navigate', depth, text: prop === 'back' ? `${who} takes you back to the page before.` : prop === 'refresh' ? `${who} asks your server for a fresh copy of this page.` : `${who} takes you to another page: ${stringArg(sf, node.arguments[0])}` })
        } else if (prop === 'set' && /cookie/i.test(obj)) {
          push({ kind: 'storage', depth, text: `${who} saves a cookie called "${stringArg(sf, node.arguments[0])}", a small note this browser keeps.` })
        } else if (/(\.emails\.send|\.sendMail)$/.test(text)) {
          push({ kind: 'network', depth, where: 'an email service', text: `${who} sends an email.` })
        } else if (/^stripe\.checkout\.sessions\.create$/.test(text)) {
          push({ kind: 'network', depth, where: 'Stripe, a payment service', text: `${who} starts a Stripe payment page.` })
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
          network(prop.toUpperCase(), stringArg(sf, node.arguments[0]))
        } else if (prop in DB_WORDS && text.includes('.from(')) {
          const m = /\.from\(\s*['"`]([^'"`]+)['"`]/.exec(text)
          push({ kind: 'database', depth, where: `the "${m?.[1] ?? 'a'}" table in your database`, text: `${who} ${DB_WORDS[prop]} the "${m?.[1] ?? 'a'}" table in your database.` })
        } else if (prop === 'preventDefault' && !depth) {
          push({ kind: 'prevent', depth, text: 'It stops the browser from doing its usual thing (like reloading the page when a form is sent).' })
        } else if (obj === 'props' && /^on[A-Z]/.test(prop) && !depth) {
          push({ kind: 'prop', depth, text: PROP_TEXT(prop) })
        }
      }
    }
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

/**
 * Trace what runs for the element at "src/App.tsx:20:5". Returns null when the location can't be read.
 * formLoc is the form around it on the page, for submit buttons that live in a file of their own.
 */
export function traceElement(root: string, loc: string, formLoc?: string | null): TraceResult | null {
  const own = traceOne(root, loc)
  if (!own || own.handlers.length || !formLoc) return own
  const form = traceOne(root, formLoc)
  if (!form?.handlers.length) return own
  return {
    ...form, file: own.file, line: own.line, files: [...new Set([...own.files, ...form.files])],
    handlers: form.handlers.filter((h) => h.event === EVENTS.onSubmit).map((h) => ({ ...h, event: SENDS_FORM })),
  }
}

const SENDS_FORM = 'When you click it, it sends the form'

function traceOne(root: string, loc: string): TraceResult | null {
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

  let viaAction = false
  const runs = (name: string, info: FileInfo, fnScope: Scope, fn: ts.Node, browserText: string): TraceStep[] => {
    ctx.seen.add(fn); ctx.files.add(info.rel)
    const server = isServerAction(fn)
    viaAction ||= server
    return [{ kind: 'run', depth: 0, fn: name, file: info.rel, line: lineOf(info.sf, fn), text: server ? `Your app sends what's in it to your server, which runs "${name}".` : browserText, ...(server ? { server, where: serverWhere(name) } : {}) },
      ...stepsOfFunction(ctx, info, fnScope, fn, 0, server)]
  }
  const stepsFor = (expr: ts.Expression, at: number): TraceStep[] => {
    const bound = boundFunction(expr)
    if (bound) return stepsFor(bound, at)
    if (ts.isIdentifier(expr) && scope.aliases.has(expr.text)) return stepsFor(scope.aliases.get(expr.text)!, at)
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
      if (fn) return runs(expr.text, file, scope, fn, `Your app runs "${expr.text}".`)
      if (scope.imports.has(expr.text)) {
        const imp = scope.imports.get(expr.text)!
        const target = resolveModule(root, file.abs, imp.spec)
        const info = target ? readSource(root, target) : null
        const tScope = info ? scan(info.sf) : null
        const exported = info && tScope ? findExport(info.sf, tScope, imp.name) : null
        if (info && tScope && exported) return runs(expr.text, info, tScope, exported, `Your app runs "${expr.text}" from another file (${shortFile(info.rel)}).`)
      }
      return []
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
      if (isServerAction(expr)) return runs('the code written on it', file, scope, expr, '')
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

  // Keep the card readable: six steps, then a count of the rest.
  const addHandler = (event: string, steps: TraceStep[]) => {
    if (steps.length > 7) steps = [...steps.slice(0, 6), { kind: 'call', depth: 0, text: `It also does ${steps.length - 6} more small things (see the code).` }]
    if (steps.length) handlers.push({ event, steps })
  }
  for (const attr of el.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer) || !attr.initializer.expression) continue
    const name = attr.name.getText(file.sf)
    // <form action={save}> and <button formAction={save}>: React runs the function when the form is sent.
    const event = name === 'action' ? EVENTS.onSubmit : name === 'formAction' ? EVENTS.onClick
      : /^on[A-Z]/.test(name) ? EVENTS[name] ?? `When the "${name.slice(2).toLowerCase()}" event happens` : null
    if (event) addHandler(event, stepsFor(attr.initializer.expression, attr.pos))
  }

  const tag = el.tagName.getText(file.sf)
  if (!handlers.length) {
    // Links: <Link to="/cart">, <NavLink>, <a href>.
    // Something inside a link, like <Link href="/cart"><Button>Cart</Button></Link>, does what the link does.
    let node: ts.Node | undefined = el
    for (let hop = 0; node && hop < 4 && !handlers.length; hop++) {
      const opening = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node : ts.isJsxElement(node) ? node.openingElement : null
      if (opening && /^(a|Link|NavLink)$|Link$/.test(opening.tagName.getText(file.sf))) {
        const attr = attrValue(opening, 'to') ?? attrValue(opening, 'href')
        const value = attr?.initializer && ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : undefined
        const to = literal(attr) ?? (value && ts.isTemplateExpression(value) ? stringArg(file.sf, value) : null)
        const outside = to && /^https?:\/\//.test(to)
        const text = !to ? 'It takes you to another page.' : outside ? `It opens another website: ${to}` : `It takes you to another page: ${to}`
        if (attr) handlers.push({ event: 'When you click it', steps: [{ kind: 'navigate', depth: 0, where: outside ? whereFor(to) : undefined, text }] })
      }
      node = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? (ts.isJsxOpeningElement(node) ? node.parent?.parent : node.parent) : node.parent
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
        const submit = attrValue(up.openingElement, 'onSubmit') ?? attrValue(up.openingElement, 'action')
        if (submit?.initializer && ts.isJsxExpression(submit.initializer) && submit.initializer.expression) {
          const steps = stepsFor(submit.initializer.expression, submit.pos)
          if (steps.length) handlers.push({ event: SENDS_FORM, steps })
        }
        break
      }
      up = up.parent
    }
  }
  const before = !handlers.length && showsData(el) ? dataSteps(ctx, file, scope, el) : []
  const result: TraceResult = { file: file.rel, line: parsed.line, handlers, files: [...ctx.files], ...(before.length ? { before } : {}) }
  if (viaAction || handlers.some((h) => h.steps.some((s) => s.server)) && /\bstartTransition\(/.test(file.sf.text)) result.errorScreen = true
  if (tag === 'form' && el.parent && ts.isJsxElement(el.parent)) result.guarded = hasBusyButton(ctx, file, scope, el.parent)
  return result
}

/** Does it show anything worked out by code, or only fixed words? */
function showsData(el: ts.JsxOpeningElement | ts.JsxSelfClosingElement): boolean {
  let found = false
  const visit = (n: ts.Node) => { if (found) return; if (ts.isJsxExpression(n) && n.expression && !ts.isStringLiteralLike(n.expression)) { found = true; return } ts.forEachChild(n, visit) }
  if (ts.isJsxOpeningElement(el)) el.parent.children.forEach(visit)
  el.attributes.properties.forEach((a) => { if (ts.isJsxAttribute(a) && !/^(className|style|key|ref)$/.test(a.name.getText())) visit(a) })
  return found
}

const isAsync = (fn: ts.Node) => !!(fn as any).modifiers?.some((m: ts.Node) => m.kind === ts.SyntaxKind.AsyncKeyword)
const DATA = new Set(['network', 'database', 'storage', 'navigate'])

/** Steps that only fetch or read, with the functions they go through. Screen updates are left out. */
const dataOnly = (steps: TraceStep[]) => (steps.some((s) => DATA.has(s.kind)) ? steps.filter((s) => DATA.has(s.kind) || s.kind === 'call') : [])

/** getServerSideProps, getStaticProps, async server parts and useEffect: how this part gets its data. */
function dataSteps(ctx: Ctx, file: FileInfo, scope: Scope, el: ts.Node): HandlerTrace[] {
  const out: HandlerTrace[] = []
  const inPages = /^(src\/)?pages\/(?!api\/)/.test(file.rel)
  if (inPages) {
    for (const name of ['getServerSideProps', 'getStaticProps', 'getInitialProps']) {
      const fn = scope.functions.get(name)?.[0]
      if (!fn) continue
      const steps = stepsOfFunction(ctx, file, scope, fn, 0, true)
      let again = ''
      const visit = (n: ts.Node) => {
        if (ts.isPropertyAssignment(n)) {
          const key = n.name.getText(file.sf)
          if (key === 'redirect' && ts.isObjectLiteralExpression(n.initializer)) {
            const to = n.initializer.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(file.sf) === 'destination')
            steps.push({ kind: 'navigate', depth: 0, server: true, text: `In some cases your server sends people to another page instead: ${stringArg(file.sf, to?.initializer)}` })
          }
          if (key === 'notFound' && n.initializer.kind === ts.SyntaxKind.TrueKeyword) steps.push({ kind: 'navigate', depth: 0, server: true, text: 'In some cases your server shows the "page not found" screen instead.' })
          if (key === 'revalidate') again = ts.isNumericLiteral(n.initializer) ? `, and again after ${n.initializer.text} seconds` : ', and again now and then'
        }
        ts.forEachChild(n, visit)
      }
      visit(fn)
      const event = name === 'getStaticProps' ? `When you build your app${again}` : 'Every time someone opens this page'
      const ready: TraceStep = { kind: 'run', depth: 0, server: true, fn: name, file: file.rel, line: lineOf(file.sf, fn), text: `Your server gets the page ready first, with "${name}".` }
      out.push({ event, steps: [ready, ...steps].slice(0, 8) })
    }
  }
  // The component it sits in.
  let owner: ts.Node | undefined = el
  let component: ts.Node | null = null
  while (owner) { if (ts.isFunctionLike(owner)) component = owner; owner = owner.parent }
  if (!component) return out
  if (isAsync(component)) {
    const steps = dataOnly(stepsOfFunction(ctx, file, scope, component, 0, true))
    if (steps.length) out.push({ event: 'Every time your server draws this part', steps: steps.slice(0, 8) })
  }
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && /^(React\.)?use(Layout)?Effect$/.test(n.expression.getText(file.sf)) && n.arguments[0]) {
      const steps = dataOnly(stepsOfFunction(ctx, file, scope, n.arguments[0], 0))
      const deps = n.arguments[1]
      const on = deps && ts.isArrayLiteralExpression(deps) ? deps.elements.map((e) => e.getText(file.sf)) : null
      const event = !on ? 'Every time this part is drawn again' : on.length ? `When this part appears, and when "${on.slice(0, 2).join('" or "')}" changes` : 'When this part first appears'
      if (steps.length) out.push({ event, steps: steps.slice(0, 8) })
    }
    ts.forEachChild(n, visit)
  }
  visit(component)
  return out
}

/** Every server call, database table and stored value in a whole file, for the app map. */
export function fileSteps(root: string, rel: string, server = false): TraceStep[] {
  const abs = safeProjectPath(root, rel)
  const file = abs ? readSource(root, abs) : null
  if (!file) return []
  return stepsOfFunction({ root, files: new Set(), seen: new Set() }, file, scan(file.sf), file.sf, 0, server || startsWithDirective(file.sf.statements, 'use server'))
}

/** <form><SubmitButton/></form>, where SubmitButton uses useFormStatus() to turn itself off while saving. */
function hasBusyButton(ctx: Ctx, file: FileInfo, scope: Scope, form: ts.JsxElement): boolean {
  let found = false
  const visit = (node: ts.Node) => {
    if (found) return
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const imp = scope.imports.get(node.tagName.getText(file.sf))
      const target = imp ? resolveModule(ctx.root, file.abs, imp.spec) : null
      const text = (target ? readSource(ctx.root, target)?.sf.text : '') ?? ''
      if (/\buseFormStatus\b/.test(text) && /\bdisabled\s*=/.test(text)) { found = true; return }
      if (node !== form.openingElement && /\bdisabled\s*=/.test(node.getText(file.sf))) { found = true; return }
    }
    ts.forEachChild(node, visit)
  }
  visit(form)
  return found
}

/** One short line per element for the page tour: the most telling thing it does. */
export function tourLine(root: string, loc: string, formLoc?: string | null): string | null {
  const t = traceElement(root, loc, formLoc)
  if (!t) return null
  if (!t.handlers.length) return 'Nothing runs when you use it.'
  const steps = t.handlers.flatMap((h) => h.steps)
  const pick = steps.find((s) => ['network', 'database', 'navigate', 'storage'].includes(s.kind))
    ?? steps.find((s) => s.kind === 'state' || s.kind === 'popup')
    ?? steps.find((s) => s.kind === 'prop' || s.kind === 'call')
    ?? steps[0]
  // "When you submit it, your server adds a new row to ..."
  if (pick.server || /^Your (app|server) /.test(pick.text)) return `${t.handlers[0].event}${t.handlers[0].event === SENDS_FORM ? ' and' : ','} y${pick.text.slice(1)}`
  const text = pick.text.replace(/^(It|That) /, '')
  return `${t.handlers[0].event}, it ${text.charAt(0).toLowerCase()}${text.slice(1)}`.replace(/it your app runs/, 'your app runs')
}
