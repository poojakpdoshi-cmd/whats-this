/**
 * Edit in place: change the words or the Tailwind classes of one part, right on the page.
 * It only ever swaps a few characters in one of your own source files, checks that the file still
 * reads as code first, and every change goes through the Undo history.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import type { History } from './history.js'
import { attrOf, plainText, type JsxOpen } from './project.js'
import { parseLoc } from './loc.js'
import { safeProjectPath } from './trace.js'

export interface Editable {
  /** The words you can change, or null with the reason. */
  text: string | null
  why?: string
  classes: string | null
  /** The project uses Tailwind, so class names like "text-lg" do something. */
  tailwind: boolean
}
export type EditResult = { ok: true; file: string; line: number } | { ok: false; reason: string }

interface Place { from: number; to: number; now: string; write: (v: string) => string }
interface Spot { abs: string; rel: string; line: number; code: string; text: Place | null; why?: string; classes: Place | null }

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Words that JSX would read as code are written as a string instead. */
const jsxWords = (v: string) => (/[{}<>&]/.test(v) ? `{${JSON.stringify(v)}}` : v)
const attrWords = (v: string) => (/["\\&\n]/.test(v) ? `{${JSON.stringify(v)}}` : `"${v}"`)

function find(root: string, loc: string, shown: string): Spot | string {
  const at = parseLoc(loc)
  const abs = at && safeProjectPath(root, at.file)
  if (!at || !abs) return "WhatsThis can't find this part's code."
  let code: string
  try {
    // A link could lead outside your project, so those are left alone.
    const real = fs.realpathSync(abs)
    if (real !== path.join(fs.realpathSync(root), path.relative(path.resolve(root), abs))) return "This file is a link to somewhere else, so WhatsThis doesn't change it."
    code = fs.readFileSync(abs, 'utf8')
  } catch { return "WhatsThis can't read this file." }
  const sf = ts.createSourceFile(abs, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let el = null as JsxOpen | null
  const look = (n: ts.Node) => {
    if (el) return
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) { const p = sf.getLineAndCharacterOfPosition(n.getStart(sf)); if (p.line + 1 === at.line && p.character + 1 === at.column) { el = n; return } }
    ts.forEachChild(n, look)
  }
  look(sf)
  const open = el as JsxOpen | null
  if (!open) return 'The code changed since you clicked. Close this card and click the part again.'

  const places: Place[] = []
  const string = (n: ts.StringLiteralLike): Place => ({ from: n.getStart(sf), to: n.end, now: n.text, write: (v) => JSON.stringify(v) })
  if (ts.isJsxOpeningElement(open)) {
    for (const c of open.parent.children) {
      if (ts.isJsxText(c) && c.text.trim()) {
        const lead = /^\s*/.exec(c.text)![0].length
        const body = c.text.trim()
        places.push({ from: c.pos + lead, to: c.pos + lead + body.length, now: clean(plainText(body)), write: jsxWords })
      } else if (ts.isJsxExpression(c) && c.expression) {
        const visit = (n: ts.Expression) => {
          if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) places.push(string(n))
          else if (ts.isParenthesizedExpression(n)) visit(n.expression)
          else if (ts.isConditionalExpression(n)) { visit(n.whenTrue); visit(n.whenFalse) }
          else if (ts.isBinaryExpression(n) && /^(&&|\|\||\?\?)$/.test(n.operatorToken.getText(sf))) { visit(n.left); visit(n.right) }
        }
        visit(c.expression)
      }
    }
  }
  if (!places.length) {
    // Boxes and pictures: their words sit in an attribute.
    for (const name of ['placeholder', 'alt', 'aria-label', 'label', 'title']) {
      const init = attrOf(open, name)?.initializer
      const lit = init && (ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression && ts.isStringLiteralLike(init.expression) ? init.expression : null)
      if (!lit) continue
      places.push(ts.isStringLiteral(init!) ? { from: init.getStart(sf), to: init.end, now: clean(plainText(init.text)), write: attrWords } : string(lit as ts.StringLiteralLike))
      break
    }
  }
  const same = places.filter((p) => clean(p.now) === clean(shown))
  const text = same.length === 1 ? same[0] : places.length === 1 ? places[0] : null
  const why = text ? undefined : places.length ? 'These words are put together from several pieces in the code, so ask your AI to change them.' : "Its words come from your data or another part of the code, so they can't be changed here."

  let classes: Place | null = null
  const attr = attrOf(open, 'className')
  if (!attr) {
    // Only on real page elements: a component of yours may ignore className.
    if (/^[a-z]/.test(open.tagName.getText(sf))) classes = { from: open.tagName.end, to: open.tagName.end, now: '', write: (v) => ` className="${v}"` }
  } else if (attr.initializer && ts.isStringLiteral(attr.initializer)) classes = { from: attr.initializer.getStart(sf), to: attr.initializer.end, now: attr.initializer.text, write: (v) => `"${v}"` }
  else if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    const e = attr.initializer.expression
    const lit = ts.isStringLiteralLike(e) ? e : ts.isCallExpression(e) && /^(cn|clsx|classNames|twMerge|cx)$/.test(e.expression.getText(sf)) && e.arguments[0] && ts.isStringLiteralLike(e.arguments[0]) ? e.arguments[0] : null
    if (lit) classes = string(lit)
  }
  return { abs, rel: at.file, line: at.line, code, text, why, classes }
}

export function usesTailwind(root: string): boolean {
  try { const p = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); return ['tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss'].some((n) => p.dependencies?.[n] ?? p.devDependencies?.[n]) } catch { return false }
}

export function editable(root: string, loc: string, shown = ''): Editable {
  const s = find(root, loc, shown)
  if (typeof s === 'string') return { text: null, why: s, classes: null, tailwind: false }
  return { text: s.text?.now ?? null, ...(s.why ? { why: s.why } : {}), classes: s.classes?.now ?? null, tailwind: usesTailwind(root) }
}

const CLASSES = /^[\w\-:/.[\]#%(),!*+@&> ]{0,600}$/
const errorsIn = (code: string, abs: string) => ((ts.createSourceFile(abs, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX) as any).parseDiagnostics?.length ?? 0) as number

export interface EditAsk {
  loc: string
  shown?: string
  /** What the person saw when they started. If the code moved on since, nothing is written. */
  wasText?: string
  wasClasses?: string
  text?: string
  classes?: string
}

export function applyEdit(root: string, history: History | null, ask: EditAsk): EditResult {
  if (!history) return { ok: false, reason: 'Undo is turned off in your settings, so WhatsThis does not change your code.' }
  const s = find(root, ask.loc, ask.shown ?? '')
  if (typeof s === 'string') return { ok: false, reason: s }
  if (!history.knows(s.rel)) return { ok: false, reason: "Undo doesn't cover this file, so WhatsThis doesn't change it." }
  const swaps: { from: number; to: number; text: string }[] = []
  const moved = { ok: false as const, reason: 'The code changed since you clicked. Close this card and click the part again.' }
  if (ask.text !== undefined && clean(ask.text) !== clean(ask.wasText ?? '')) {
    if (!s.text) return { ok: false, reason: s.why! }
    if (clean(s.text.now) !== clean(ask.wasText ?? '')) return moved
    const next = clean(ask.text)
    if (!next) return { ok: false, reason: 'Type some words first. To take a part away, ask your AI.' }
    if (next.length > 1000) return { ok: false, reason: 'That is too long to change here.' }
    swaps.push({ from: s.text.from, to: s.text.to, text: s.text.write(next) })
  }
  if (ask.classes !== undefined && clean(ask.classes) !== clean(ask.wasClasses ?? '')) {
    if (!s.classes) return { ok: false, reason: 'How this looks is worked out in the code, so ask your AI to change it.' }
    if (clean(s.classes.now) !== clean(ask.wasClasses ?? '')) return moved
    if (!CLASSES.test(ask.classes)) return { ok: false, reason: 'Class names can only have letters, numbers and signs like - : / [ ].' }
    swaps.push({ from: s.classes.from, to: s.classes.to, text: s.classes.write(clean(ask.classes)) })
  }
  if (!swaps.length) return { ok: false, reason: 'Nothing is different yet.' }
  let code = s.code
  for (const x of swaps.sort((a, b) => b.from - a.from)) code = code.slice(0, x.from) + x.text + code.slice(x.to)
  if (errorsIn(code, s.abs) > errorsIn(s.code, s.abs)) return { ok: false, reason: 'That would break the code, so nothing was changed.' }
  // An edit of its own: Undo takes back this and nothing else.
  history.mark()
  if (fs.readFileSync(s.abs, 'utf8') !== s.code) return moved
  fs.writeFileSync(s.abs, code)
  history.mark()
  return { ok: true, file: s.rel, line: s.line }
}
