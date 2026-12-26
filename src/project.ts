/** What is in the project: its source files, its pages, and every element your code draws. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { lineOf, readSource, resolveModule, safeProjectPath, scan, type FileInfo } from './trace.js'

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'public', '__tests__', '__mocks__', 'test', 'tests', 'e2e', 'cypress'])
const SOURCE = /\.[jt]sx?$/
const NOT_APP = /(\.(test|spec|stories|config)\.[cm]?[jt]sx?|\.d\.ts)$/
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
    else if (ts.isStringLiteralLike(n) && !ts.isJsxAttribute(n.parent) && (ts.isJsxExpression(n.parent) || ts.isConditionalExpression(n.parent) || ts.isBinaryExpression(n.parent))) out += `${ts.isConditionalExpression(n.parent) && n.parent.whenFalse === n && ts.isStringLiteralLike(n.parent.whenTrue) ? ' / ' : ' '}${n.text} `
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

export interface Page { route: string; file: string }

/** The pages of the app: Next.js folders, React Router routes, or the one page that everything sits on. */
export function pagesOf(root: string, files = sourceFiles(root)): { kind: 'next' | 'router' | 'single'; pages: Page[] } {
  const next: Page[] = []
  for (const f of files) {
    const app = /^(?:src\/)?app\/(?:(.*)\/)?page\.[jt]sx?$/.exec(f)
    if (app) next.push({ route: '/' + (app[1] ?? '').split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/'), file: f })
    const pages = /^(?:src\/)?pages\/(?!api\/)(.+)\.[jt]sx?$/.exec(f)
    if (pages && !/(^|\/)_|^(404|500)$/.test(pages[1]) && isNext(root)) next.push({ route: '/' + pages[1].replace(/(^|\/)index$/, ''), file: f })
  }
  if (next.length) return { kind: 'next', pages: next.sort(byRoute) }

  const routes: Page[] = []
  for (const f of files) {
    const info = openFile(root, f)
    if (!info || !/<Route\b|create\w*Router|useRoutes/.test(info.sf.text)) continue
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
      const visit = (x: ts.Node) => { if (ts.isJsxOpeningElement(x) || ts.isJsxSelfClosingElement(x)) { const t = x.tagName.getText(info.sf); if (/^[A-Z]/.test(t) && !/^(Suspense|Navigate|Fragment)$/.test(t)) name = t } ts.forEachChild(x, visit) }
      if (n) visit(n)
      return name
    }
    const join = (base: string, p: string) => (p.startsWith('/') ? p : `${base.replace(/\/?\*?$/, '')}/${p}`).replace(/(.)\/$/, '$1') || '/'
    const visit = (n: ts.Node, base: string) => {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
        const open = ts.isJsxElement(n) ? n.openingElement : n
        if (/^Route$/.test(open.tagName.getText(info.sf))) {
          const p = attrText(open, 'path')
          const at = p === null ? base : join(base, p)
          const element = attrOf(open, 'element') ?? attrOf(open, 'component') ?? attrOf(open, 'Component')
          const init = element?.initializer
          const direct = init && ts.isJsxExpression(init) && init.expression && ts.isIdentifier(init.expression) ? init.expression.text : undefined
          if (element && (p !== null || attrOf(open, 'index'))) routes.push({ route: at || '/', file: fileOf(direct ?? shown(element)) })
          if (ts.isJsxElement(n)) n.children.forEach((c) => visit(c, at))
          return
        }
      }
      if (ts.isObjectLiteralExpression(n)) {
        const prop = (k: string) => n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(info.sf) === k)?.initializer
        const p = prop('path')
        const element = prop('element') ?? prop('Component')
        const kids = prop('children')
        if (element || (p && kids)) {
          const at = p && ts.isStringLiteralLike(p) ? join(base, p.text) : base
          if (element && (p || prop('index'))) routes.push({ route: at || '/', file: fileOf(ts.isIdentifier(element) ? element.text : shown(element)) })
          if (kids) visit(kids, at)
          return
        }
      }
      ts.forEachChild(n, (c) => visit(c, base))
    }
    visit(info.sf, '')
  }
  if (routes.length) return { kind: 'router', pages: [...new Map(routes.map((r) => [r.route, r])).values()].sort(byRoute) }

  const main = ['src/App', 'src/app', 'App', 'src/main', 'src/index'].flatMap((b) => ['.tsx', '.jsx', '.ts', '.js'].map((e) => b + e)).find((f) => files.includes(f))
  return { kind: 'single', pages: main ? [{ route: '/', file: main }] : [] }
}

const byRoute = (a: Page, b: Page) => (a.route < b.route ? -1 : 1)

export function isNext(root: string): boolean {
  try { const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); return !!(p.dependencies?.next ?? p.devDependencies?.next) } catch { return false }
}

/** Your own files that a file uses, and those use, and so on. */
export function filesBehind(root: string, start: string, max = 60): string[] {
  const seen = new Set([start])
  for (const f of seen) {
    const info = openFile(root, f)
    if (!info || seen.size > max) continue
    for (const st of info.sf.statements) {
      if (!(ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) || !st.moduleSpecifier || !ts.isStringLiteral(st.moduleSpecifier)) continue
      if (ts.isImportDeclaration(st) && st.importClause?.isTypeOnly) continue
      const abs = resolveModule(root, info.abs, st.moduleSpecifier.text)
      if (abs) seen.add(path.relative(root, abs).split(path.sep).join('/'))
    }
  }
  return [...seen]
}

export const lineIn = (file: FileInfo, node: ts.Node) => lineOf(file.sf, node)
