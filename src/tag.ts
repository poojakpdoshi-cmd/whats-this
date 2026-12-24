import { parse } from '@babel/parser'
import MagicString from 'magic-string'
import path from 'node:path'

export const DEFAULT_ATTRIBUTE = 'data-wt-loc'

export interface TagOptions {
  /** Project root; locations are written relative to it. */
  root: string
  /** Attribute name to write. Default: data-wt-loc */
  attribute?: string
  /** Also tag components like <Button> (default true). Most pass the attribute down to the page. */
  components?: boolean
  /** Also read plain .js files, where Next.js projects without TypeScript keep their JSX. Default false. */
  js?: boolean
  /** Adds this script to the end of <body>, for apps with no index.html (Next.js). */
  bodyScript?: string
}

// React's own building blocks warn or do nothing with extra props, so they are left alone.
const SKIP = new Set(['Fragment', 'StrictMode', 'Suspense', 'Profiler', 'Routes', 'Route', 'Outlet', 'Navigate'])

function tagKind(name: any): 'host' | 'component' | null {
  if (name.type === 'JSXIdentifier') {
    if (/^[a-z]/.test(name.name)) return 'host'
    return SKIP.has(name.name) || /(Provider|Consumer|Context)$/.test(name.name) ? null : 'component'
  }
  if (name.type === 'JSXMemberExpression') {
    const last = name.property?.name ?? ''
    return SKIP.has(last) || /^(Provider|Consumer)$/.test(last) ? null : 'component'
  }
  return null // namespaced names like <svg:rect>
}

export interface TagResult {
  code: string
  map: ReturnType<MagicString['generateMap']>
  /** How many elements were tagged. */
  count: number
}

export { parseLoc } from './loc.js'
export type { SourceLocation } from './loc.js'

const JSX_FILE = /\.[jt]sx$/

export function isJsxFile(id: string): boolean {
  return JSX_FILE.test(id.split('?')[0])
}

/**
 * Adds data-wt-loc="file:line:column" to every element (div, button, form,
 * ...) and component (<Button>, <motion.div>) in a JSX/TSX module. React's
 * own building blocks (Fragment, Suspense, providers, routes) are left alone.
 * Returns null when nothing changed.
 */
export function tagJsx(code: string, id: string, options: TagOptions): TagResult | null {
  const file = id.split('?')[0]
  if (!(isJsxFile(file) || (options.js && file.endsWith('.js'))) || /[\\/]node_modules[\\/]/.test(file)) return null
  if (!code.includes('<')) return null

  const attribute = options.attribute ?? DEFAULT_ATTRIBUTE
  let ast
  try {
    ast = parse(code, {
      sourceType: 'module',
      plugins: file.endsWith('.tsx') ? ['jsx', 'typescript'] : ['jsx'],
      errorRecovery: false,
    })
  } catch {
    // Leave broken files to the next plugin, which reports the real error.
    return null
  }

  const rel = path.relative(options.root, file).split(path.sep).join('/').replace(/"/g, '%22')
  const s = new MagicString(code)
  let count = 0

  const visit = (node: any): void => {
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'JSXOpeningElement') {
      const name = node.name
      const kind = tagKind(name)
      const wanted = kind === 'host' || (kind === 'component' && options.components !== false)
      const already = node.attributes.some(
        (a: any) => a.type === 'JSXAttribute' && a.name?.name === attribute,
      )
      // The tag goes right after the name, before any {...props}. So when a component like
      // <Button> passes its props down, the place where *you* used <Button> wins: that is
      // where your onClick lives.
      if (wanted && !already && node.loc) {
        const { line, column } = node.loc.start
        s.appendLeft(name.end, ` ${attribute}="${rel}:${line}:${column + 1}"`)
        count++
      }
    }
    if (options.bodyScript && node.type === 'JSXElement' && node.openingElement.name.name === 'body' && node.closingElement) {
      s.appendLeft(node.closingElement.start, `<script type="module" async src=${JSON.stringify(options.bodyScript)}></script>`)
    }
    for (const key in node) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'leadingComments' || key === 'trailingComments') continue
      const child = node[key]
      if (Array.isArray(child)) child.forEach(visit)
      else if (child && typeof child === 'object') visit(child)
    }
  }
  visit(ast.program)

  if (count === 0) return null
  return { code: s.toString(), map: s.generateMap({ source: file, hires: 'boundary', includeContent: true }), count }
}
