import { parse } from '@babel/parser'
import MagicString from 'magic-string'
import path from 'node:path'

export const DEFAULT_ATTRIBUTE = 'data-wt-loc'

export interface TagOptions {
  /** Project root; locations are written relative to it. */
  root: string
  /** Attribute name to write. Default: data-wt-loc */
  attribute?: string
}

export interface TagResult {
  code: string
  map: ReturnType<MagicString['generateMap']>
  /** How many elements were tagged. */
  count: number
}

export interface SourceLocation {
  file: string
  line: number
  column: number
}

/** Turns "src/App.tsx:12:5" back into its parts. Returns null when it isn't one. */
export function parseLoc(value: string): SourceLocation | null {
  const m = /^(.+):(\d+):(\d+)$/.exec(value)
  if (!m) return null
  return { file: m[1], line: Number(m[2]), column: Number(m[3]) }
}

const JSX_FILE = /\.[jt]sx$/

export function isJsxFile(id: string): boolean {
  return JSX_FILE.test(id.split('?')[0])
}

/**
 * Adds data-wt-loc="file:line:column" to every host element (div, button,
 * form, ...) in a JSX/TSX module. Components (<Button>), member tags
 * (<motion.div>) and fragments are left alone because they may not pass
 * unknown props down to the DOM. Returns null when nothing changed.
 */
export function tagJsx(code: string, id: string, options: TagOptions): TagResult | null {
  const file = id.split('?')[0]
  if (!isJsxFile(file) || file.includes('/node_modules/')) return null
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
      const isHost = name.type === 'JSXIdentifier' && /^[a-z]/.test(name.name)
      const already = node.attributes.some(
        (a: any) => a.type === 'JSXAttribute' && a.name?.name === attribute,
      )
      if (isHost && !already && node.loc) {
        const { line, column } = node.loc.start
        s.appendLeft(name.end, ` ${attribute}="${rel}:${line}:${column + 1}"`)
        count++
      }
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
