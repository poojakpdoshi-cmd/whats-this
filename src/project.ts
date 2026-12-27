/** What is in the project: its source files, its pages, and every element your code draws. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { lineOf, readSource, resolveModule, safeProjectPath, scan, type FileInfo } from './trace.js'

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'public', '__tests__', '__mocks__', 'test', 'tests', 'e2e', 'cypress', 'playwright', 'testing', 'test-utils', 'mocks', 'fixtures', '__fixtures__', 'stories', 'generated', '__generated__'])
const SOURCE = /\.[cm]?[jt]sx?$/
const NOT_APP = /(\.(test|spec|stories|story|config|cy|mock|gen|bench)\.[cm]?[jt]sx?|\.d\.ts)$|(^|\/)(setup-?tests?|mock-server)\.[jt]sx?$/i
const MAX_FILES = 2000

/** Your app's own code, without tests, settings files and installed packages. */
export function sourceFiles(root: string): string[] {
  const out: string[] = []
  const visit = (dir: string) => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }) } catch { return }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (out.length >= MAX_FILES || e.name.startsWith('.')) continue
      const rel = dir ? `${dir}/${e.name}` : e.name
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) visit(rel) } else if (e.isFile() && SOURCE.test(e.name) && !NOT_APP.test(e.name)) out.push(rel)
    }
  }
  visit('')
  return out
}

/** Code that runs on your server or on your own computer, never in a visitor's browser. As far as the file itself shows. */
export function onServerSide(f: string, text: string, next: boolean): boolean {
  if (/^(src\/)?(server|backend|api|functions|supabase|scripts|prisma|netlify|bin|db|drizzle|migrations)\//.test(f) || /^\s*['"]use server['"]/.test(text)) return true
  if (/(^|\/)(seed|migrate)\.[jt]s$|(^|\/)db\/(seed|migrate|setup|reset)\w*\.[jt]s$/.test(f)) return true
  // Only code on the server can read a setting that isn't public.
  if (next && !/^\s*['"]use client['"]/.test(text) && /process\.env\.(?!NEXT_PUBLIC_|NODE_ENV|VERCEL)[A-Z]/.test(text)) return true
  if (next && (/(^|\/)(route|middleware|proxy|instrumentation)\.[jt]s$|(^|\/)pages\/api\//.test(f) || /from ['"](server-only|next\/headers)['"]/.test(text))) return true
  return /from ['"](node:[\w/]+|express|fastify|koa|hono|fs|path|http|child_process)['"]|require\(['"](express|fs|path|http|dotenv)['"]\)/.test(text)
}

export function openFile(root: string, rel: string): FileInfo | null {
  const abs = safeProjectPath(root, rel)
  return abs ? readSource(root, abs) : null
}

export type JsxOpen = ts.JsxOpeningElement | ts.JsxSelfClosingElement
export const attrOf = (el: JsxOpen, name: string): ts.JsxAttribute | undefined =>
  el.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name)

/** The words of an attribute written right in the code: to="/cart", or to={'/cart'}. */
export function attrText(el: JsxOpen, name: string): string | null {
  const init = attrOf(el, name)?.initializer
  if (!init) return null
  if (ts.isStringLiteral(init)) return init.text
  return ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression) ? init.expression.text : null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
export const plainText = (raw: string) => raw.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_m, n) => ENTITIES[n]).replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n) || 32)).replace(/\s+/g, ' ')

/** The fixed words inside an element, the ones you can read in the code. */
export function wordsIn(node: ts.Node, max = 200): string {
  let out = ''
  const visit = (n: ts.Node) => {
    if (out.length > max) return
    if (ts.isJsxText(n)) out += plainText(n.text)
    else if (ts.isStringLiteralLike(n) && !(ts.isBinaryExpression(n.parent) && /^[!=]==?$/.test(n.parent.operatorToken.getText())) && !ts.isJsxAttribute(n.parent) && (ts.isJsxExpression(n.parent) || ts.isConditionalExpression(n.parent) || ts.isBinaryExpression(n.parent))) out += `${ts.isConditionalExpression(n.parent) && n.parent.whenFalse === n && ts.isStringLiteralLike(n.parent.whenTrue) ? ' / ' : ' '}${n.text} `
    else if (!ts.isJsxAttributes(n) && !ts.isCallExpression(n)) ts.forEachChild(n, visit)
    else if (ts.isCallExpression(n)) n.arguments.forEach((a) => { if (ts.isArrowFunction(a)) ts.forEachChild(a, visit) })
  }
  ts.forEachChild(node, visit)
  return out.replace(/\s+/g, ' ').trim()
}

export interface FoundElement { el: JsxOpen; tag: string; loc: string; line: number; component: string }

/** Every element and component use in a file, with the name of the component it sits in. */
export function elementsIn(file: FileInfo): FoundElement[] {
  const out: FoundElement[] = []
  const visit = (n: ts.Node, component: string) => {
    if (ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) component = n.name.text
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z]/.test(n.name.text)) component = n.name.text
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const p = file.sf.getLineAndCharacterOfPosition(n.getStart(file.sf))
      out.push({ el: n, tag: n.tagName.getText(file.sf), loc: `${file.rel}:${p.line + 1}:${p.character + 1}`, line: p.line + 1, component })
    }
    ts.forEachChild(n, (c) => visit(c, component))
  }
  visit(file.sf, '')
  return out
}

/** The text a name stands for: '/cart', or paths.cart.path from another file of yours. */
export function textOf(root: string, info: FileInfo, expr: ts.Expression | undefined, hops = 2): string | null {
  if (!expr) return null
  if (ts.isStringLiteralLike(expr)) return expr.text
  const names: string[] = []
  let base: ts.Expression = expr
  while (ts.isPropertyAccessExpression(base)) { names.unshift(base.name.text); base = base.expression }
  if (!ts.isIdentifier(base)) return null
  const name = base.text
  const bare = (x: ts.Expression): ts.Expression => (ts.isAsExpression(x) || ts.isSatisfiesExpression(x) || ts.isParenthesizedExpression(x) ? bare(x.expression) : x)
  for (const st of info.sf.statements) if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
    if (!ts.isIdentifier(d.name) || d.name.text !== name || !d.initializer) continue
    let at: ts.Expression = bare(d.initializer)
    for (const n of names) {
      const p: ts.PropertyAssignment | undefined = ts.isObjectLiteralExpression(at) ? at.properties.find((x): x is ts.PropertyAssignment => ts.isPropertyAssignment(x) && x.name.getText(info.sf).replace(/['"]/g, '') === n) : undefined
      if (!p) return null
      at = bare(p.initializer)
    }
    return ts.isStringLiteralLike(at) ? at.text : null
  }
  const imp = scan(info.sf).imports.get(name)
  const abs = imp && hops ? resolveModule(root, info.abs, imp.spec) : null
  const there = abs ? readSource(root, abs) : null
  return there ? textOf(root, there, names.length ? expr : ts.factory.createIdentifier(imp!.name), hops - 1) : null
}

export interface Page { route: string; file: string }

/** The pages of the app: Next.js folders, React Router routes, or the one page that everything sits on. */
export function pagesOf(root: string, files = sourceFiles(root)): { kind: 'next' | 'router' | 'single'; pages: Page[]; /** Some addresses are made in code that can't be read here. */ partial?: boolean } {
  const next: Page[] = []
  for (const f of files) {
    const app = /^(?:src\/)?app\/(?:(.*)\/)?page\.[jt]sx?$/.exec(f)
    if (app) next.push({ route: '/' + (app[1] ?? '').split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/'), file: f })
    const pages = /^(?:src\/)?pages\/(?!api\/)(.+)\.[jt]sx?$/.exec(f)
    if (pages && !/(^|\/)_|^(404|500)$/.test(pages[1]) && isNext(root)) next.push({ route: '/' + pages[1].replace(/(^|\/)index$/, ''), file: f })
  }
  // @stats and its neighbours are drawn on the same page: name the page once, by its main file.
  if (next.length) return { kind: 'next', pages: [...new Map(next.sort((a, b) => Number(b.file.includes('/@')) - Number(a.file.includes('/@'))).map((p) => [p.route, p])).values()].sort(byRoute) }

  const routes: Page[] = []
  let partial = false
  for (const f of files) {
    const info = openFile(root, f)
    if (!info || !/<\w*Route\b|create\w*Router|useRoutes|create(Lazy)?FileRoute|@react-router\/dev\/routes/.test(info.sf.text)) continue
    const scope = scan(info.sf)
    const fileOf = (name: string | undefined) => {
      if (!name) return f
      const imp = scope.imports.get(name)
      const lazy = new RegExp(`\\b${name}\\s*=\\s*(?:React\\.)?lazy\\([^)]*import\\(\\s*['"]([^'"]+)`).exec(info.sf.text)
      const abs = resolveModule(root, info.abs, imp?.spec ?? lazy?.[1] ?? '')
      return abs ? path.relative(root, abs).split(path.sep).join('/') : f
    }
    /** <Guard><Cart/></Guard>: the last component in there is usually the page. */
    const shown = (n: ts.Node | undefined): string | undefined => {
      let name: string | undefined
      const visit = (x: ts.Node) => { if (ts.isJsxOpeningElement(x) || ts.isJsxSelfClosingElement(x)) { const t = x.tagName.getText(info.sf); if (/^[A-Z]/.test(t) && !/^(Suspense|Navigate|Redirect|Fragment|Switch|Routes)$|Route$/.test(t)) name = t } ts.forEachChild(x, visit) }
      if (n) visit(n)
      return name
    }
    const join = (base: string, p: string) => (p.startsWith('/') ? p : `${base.replace(/\/?\*?$/, '')}/${p}`).replace(/(.)\/$/, '$1') || '/'
    const rel = (abs: string | null) => (abs ? path.relative(root, abs).split(path.sep).join('/') : f)
    // TanStack Router: createFileRoute('/_authenticated/users/$id')({ component: User })
    const own = /create(?:Lazy)?FileRoute\(\s*['"`]([^'"`]*)['"`]/.exec(info.sf.text)
    if (own) {
      const parts = own[1].split('/').filter(Boolean)
      const last = parts.at(-1) ?? ''
      // "/_authenticated" only wraps other pages.
      if (!own[1].endsWith('/') && /^(_|\(.*\)$)/.test(last)) continue
      const route = '/' + parts.filter((s) => !/^_|^\(.*\)$/.test(s)).map((s) => (s === '$' ? '*' : s.replace(/^\$/, ':').replace(/_$/, ''))).join('/')
      const page = { route, file: fileOf(/\bcomponent:\s*([A-Z]\w*)/.exec(info.sf.text)?.[1]) }
      // "/settings/" is the page, "/settings" the frame around it.
      if (own[1].endsWith('/')) routes.push(page); else routes.unshift(page)
      continue
    }
    // React Router's own list: route('about', 'routes/about.tsx'), index('routes/home.tsx')
    if (/@react-router\/dev\/routes/.test(info.sf.text)) {
      const file = (x?: ts.Expression) => { const t = textOf(root, info, x); return t ? rel(resolveModule(root, info.abs, './' + t.replace(/^\.\//, '').replace(/\.[jt]sx?$/, ''))) : f }
      const list = (n: ts.Node, base: string) => {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
          const [a, b, c] = n.arguments
          const kind = n.expression.text
          if (kind === 'index') return void routes.push({ route: base || '/', file: file(a) })
          if (kind === 'route') { const at = join(base, textOf(root, info, a) ?? ''); routes.push({ route: at, file: file(b) }); if (c) list(c, at); return }
          if (kind === 'prefix') { const at = join(base, textOf(root, info, a) ?? ''); if (b) list(b, at); return }
          if (kind === 'flatRoutes') partial = true
        }
        ts.forEachChild(n, (c) => list(c, base))
      }
      list(info.sf, '')
      continue
    }
    const visit = (n: ts.Node, base: string) => {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
        const open = ts.isJsxElement(n) ? n.openingElement : n
        const tag = open.tagName.getText(info.sf)
        // <PrivateRoute path="/me"> is one too, a <PrivateRoute> without a path is only a guard.
        if (tag === 'Route' || (/Route$/.test(tag) && attrOf(open, 'path'))) {
          const init0 = attrOf(open, 'path')?.initializer
          const p = attrText(open, 'path') ?? (init0 && ts.isJsxExpression(init0) ? textOf(root, info, init0.expression) : null)
          if (p === null && init0) partial = true
          const at = p === null ? base : join(base, p)
          const element = attrOf(open, 'element') ?? attrOf(open, 'component') ?? attrOf(open, 'Component') ?? attrOf(open, 'render')
          const init = element?.initializer
          const direct = init && ts.isJsxExpression(init) && init.expression && ts.isIdentifier(init.expression) ? init.expression.text : undefined
          if (element && (p !== null || attrOf(open, 'index'))) routes.push({ route: at || '/', file: fileOf(direct ?? shown(element)) })
          // Older style: <Route path="/cart"><Cart /></Route>
          const inside = !element && p !== null && ts.isJsxElement(n) ? n.children.map((c) => shown(c)).filter(Boolean).at(-1) : undefined
          if (inside) routes.push({ route: at || '/', file: fileOf(inside) })
          if (ts.isJsxElement(n)) n.children.forEach((c) => visit(c, at))
          return
        }
      }
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (k: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(info.sf) === k)?.initializer
        const p = prop('path')
        const lazy = /import\(\s*['"]([^'"]+)/.exec(prop('lazy')?.getText(info.sf) ?? '')?.[1]
        const element = prop('element') ?? prop('Component') ?? prop('lazy')
        const kids = prop('children')
        if (element || (p && kids)) {
          const said = textOf(root, info, p)
          if (p && said === null) partial = true
          const at = said !== null ? join(base, said) : base
          if (element && (said !== null || prop('index'))) routes.push({ route: at || '/', file: lazy ? rel(resolveModule(root, info.abs, lazy)) : fileOf(ts.isIdentifier(element) ? element.text : shown(element)) })
          if (kids) visit(kids, at)
          return
        }
      }
      ts.forEachChild(n, (c) => visit(c, base))
    }
    visit(info.sf, '')
  }
  if (routes.length) return { kind: 'router', pages: [...new Map(routes.map((r) => [r.route, r])).values()].sort(byRoute), ...(partial ? { partial } : {}) }

  const main = ['src/App', 'src/app', 'App', 'src/main', 'src/index'].flatMap((b) => ['.tsx', '.jsx', '.ts', '.js'].map((e) => b + e)).find((f) => files.includes(f))
  return { kind: 'single', pages: main ? [{ route: '/', file: main }] : [] }
}

const byRoute = (a: Page, b: Page) => (a.route < b.route ? -1 : 1)

export function isNext(root: string): boolean {
  try { const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); return !!(p.dependencies?.next ?? p.devDependencies?.next) } catch { return false }
}

/** Your own files that a file names: import, export from, lazy(() => import('./Chart')), require('./routes'). */
export function importsOf(root: string, f: string, types = false): string[] {
  const info = openFile(root, f)
  if (!info) return []
  const out = new Set<string>()
  const add = (spec: string) => { const abs = resolveModule(root, info.abs, spec); if (abs) out.add(path.relative(root, abs).split(path.sep).join('/')) }
  for (const st of info.sf.statements) {
    if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue
    if (!types && ts.isImportDeclaration(st) && st.importClause?.isTypeOnly) continue
    add(st.moduleSpecifier.text)
  }
  for (const m of info.sf.text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]/g)) add(m[1])
  return [...out]
}

/** Your own files that a file uses, and those use, and so on. */
export function filesBehind(root: string, start: string, max = 400, types = false): string[] {
  const seen = new Set([start])
  for (const f of seen) if (seen.size <= max) for (const x of importsOf(root, f, types)) seen.add(x)
  return [...seen]
}

export const lineIn = (file: FileInfo, node: ts.Node) => lineOf(file.sf, node)
