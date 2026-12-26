/** "What did the AI just change?": an edit in plain words, file by file, without showing code. */
import ts from 'typescript'
import { elementsIn, openFile, sourceFiles, wordsIn, attrText } from './project.js'
import { shortFile } from './loc.js'
import type { FileInfo } from './trace.js'

export interface FileChange { file: string; before: string; after: string }
export interface ChangeNote { file: string; lines: string[]; warn: string[] }
export interface ChangeSummary { headline: string; files: ChangeNote[] }

const quote = (s: string) => `"${s.length > 50 ? s.slice(0, 47) + '...' : s}"`
const some = (list: string[], n = 3) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '')

function parse(file: string, text: string): FileInfo {
  return { rel: file, abs: '/' + file, sf: ts.createSourceFile('/' + file, text, ts.ScriptTarget.Latest, true, /x$|\.js$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS) }
}

const printer = ts.createPrinter({ removeComments: true })
const count = (list: string[]) => { const m = new Map<string, number>(); for (const x of list) m.set(x, (m.get(x) ?? 0) + 1); return m }

/** Something you can press or fill in: what it says, how it is wired, how it looks, and its code. */
interface Usable { says: string; kind: string; wired: string; look: string; code: string }

interface Facts { functions: Map<string, string>; usable: Usable[]; texts: string[]; classes: string[]; calls: string[]; packages: string[]; names: string[]; whole: string }

function factsOf(file: FileInfo): Facts {
  const f: Facts = { functions: new Map(), usable: [], texts: [], classes: [], calls: [], packages: [], names: [], whole: printer.printFile(file.sf).replace(/\s+/g, ' ') }
  const print = (n: ts.Node) => printer.printNode(ts.EmitHint.Unspecified, n, file.sf).replace(/\s+/g, ' ')
  for (const { el, tag } of elementsIn(file)) {
    const label = ts.isJsxOpeningElement(el) ? wordsIn(el.parent) : ''
    const name = tag.toLowerCase()
    const kind = /button$/.test(name) ? 'a button' : /^(a|link|navlink)$/.test(name) ? 'a link' : /^(input|textarea|select)$/.test(name) ? 'a box to fill in' : /^(img|image)$/.test(name) ? 'a picture' : name === 'form' ? 'a form' : ''
    const says = label || attrText(el, 'placeholder') || attrText(el, 'aria-label') || attrText(el, 'alt') || ''
    const attrs = el.attributes.properties.filter((a) => !(ts.isJsxAttribute(a) && /^(className|style|placeholder|aria-label|alt|title)$/.test(a.name.getText(file.sf)))).map(print).join(' ')
    if (kind) f.usable.push({ says: says ? `${kind} that says ${quote(says)}` : kind, kind, wired: attrs, look: attrText(el, 'className') ?? '', code: print(ts.isJsxOpeningElement(el) ? el.parent : el) })
  }
  const visit = (n: ts.Node, depth: number) => {
    const name = ts.isFunctionDeclaration(n) ? n.name?.text : ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer) || (ts.isCallExpression(n.initializer) && /^[A-Z]|use(Callback|Memo)/.test(n.name.text + n.initializer.expression.getText(file.sf)))) ? n.name.text : undefined
    if (name) f.functions.set(name, print(n))
    if (ts.isJsxText(n) && n.text.trim()) f.texts.push(n.text.replace(/\s+/g, ' ').trim())
    if (ts.isJsxAttribute(n)) { const a = n.name.getText(file.sf); if (a === 'className' || a === 'style') f.classes.push(n.getText(file.sf)) }
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !/^[.@~]\/|^\./.test(n.moduleSpecifier.text)) f.packages.push(n.moduleSpecifier.text)
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText(file.sf)
      const arg = n.arguments[0]
      const url = arg && (ts.isStringLiteralLike(arg) ? arg.text : ts.isTemplateExpression(arg) ? arg.getText(file.sf).slice(1, -1).replace(/\$\{[^}]*\}/g, '…') : null)
      const verb = /^(?:axios|api|http|client)\.(get|post|put|patch|delete)$/.exec(callee)?.[1]
      if (url && (callee === 'fetch' || verb)) f.calls.push(`${(verb ?? /method:\s*['"](\w+)/.exec(n.arguments[1]?.getText(file.sf) ?? '')?.[1] ?? 'GET').toUpperCase()} ${url}`)
      const table = /\.from\(\s*['"]([^'"]+)['"]\s*\)$/.exec(callee.replace(/\.\w+$/, ''))
      if (table) f.calls.push(`the "${table[1]}" table (${callee.split('.').pop()})`)
    }
    if (ts.isPropertyAccessExpression(n)) f.names.push(n.name.text)
    if ((ts.isPropertyAssignment(n) || ts.isPropertySignature(n) || ts.isShorthandPropertyAssignment(n)) && ts.isIdentifier(n.name)) f.names.push(n.name.text)
    ts.forEachChild(n, (c) => visit(c, depth + 1))
  }
  visit(file.sf, 0)
  return f
}

const gone = (a: string[], b: string[]) => { const left = count(b); return a.filter((x) => { const n = left.get(x) ?? 0; if (n) left.set(x, n - 1); return !n }) }

/** A name swapped for a new one that nothing else in the project knows is how values quietly get lost. */
function renamed(root: string, change: FileChange, a: Facts, b: Facts): string[] {
  const lost = gone(a.names, b.names)
  const fresh = [...new Set(gone(b.names, a.names))].filter((n) => !a.names.includes(n))
  if (!lost.length || !fresh.length) return []
  const others = sourceFiles(root).filter((f) => f !== change.file).map((f) => ({ f, text: openFile(root, f)?.sf.text ?? '' }))
  const uses = (text: string, name: string) => new RegExp(`(\\.${name}\\b|\\b${name}\\??\\s*[:,}])`).test(text)
  const out: string[] = []
  for (const name of fresh) {
    if (others.some((o) => uses(o.text, name))) continue
    // The old name must have been in the same function that has the new one now.
    for (const old of new Set(lost)) {
      const same = [...b.functions].some(([fn, code]) => uses(code, name) && a.functions.has(fn) && uses(a.functions.get(fn)!, old) && !uses(a.functions.get(fn)!, name))
      const still = others.filter((o) => uses(o.text, old)).map((o) => shortFile(o.f))
      const here = b.names.includes(old)
      if (same && (still.length || here)) {
        out.push(`It now uses the name "${name}" where it used "${old}", but ${still.length ? some(still) : 'the rest of this file'} still use${still.length === 1 || !still.length ? 's' : ''} "${old}". If they mean the same thing, values can get lost.`)
        break
      }
    }
  }
  return out.slice(0, 2)
}

export function describeFile(root: string, c: FileChange): ChangeNote {
  const note: ChangeNote = { file: c.file, lines: [], warn: [] }
  const say = (t: string) => { note.lines.push(t) }
  if (!c.before && c.after) say('This file is new.')
  if (c.before && !c.after) { say('This file was deleted.'); return note }
  if (/\.(css|scss|sass|less)$/.test(c.file)) { if (c.before) say('It changes how things look (colors, sizes or spacing).'); return note }
  if (!/\.[jt]sx?$/.test(c.file)) { if (c.before) say(/\.(sql|prisma)$/.test(c.file) ? 'It changes your database layout.' : /\.json$/.test(c.file) ? 'It changes settings or saved data.' : 'Its text changed.'); return note }

  const a = factsOf(parse(c.file, c.before))
  const b = factsOf(parse(c.file, c.after))
  if (a.whole === b.whole) { say('Only comments or spacing changed. It works the same.'); return note }
  const missing = (x: Usable[], y: Usable[]) => { const left = count(y.map((u) => u.says)); return x.filter((u) => { const n = left.get(u.says) ?? 0; if (n) left.set(u.says, n - 1); return !n }) }
  const added = missing(b.usable, a.usable)
  const removed = missing(a.usable, b.usable)
  if (c.before) {
    // The same button with new words, not one gone and another one here.
    for (const same of [(x: Usable, y: Usable) => x.kind === y.kind && !!x.wired && x.wired === y.wired, (x: Usable, y: Usable) => x.kind === y.kind && removed.filter((r) => r.kind === x.kind).length === 1 && added.filter((r) => r.kind === x.kind).length === 1]) {
      for (const r of [...removed]) {
        const n = added.find((x) => same(r, x))
        if (!n) continue
        say(`The words on ${r.kind.replace(/^a /, 'the ')} changed: ${r.says.split(' that says ')[1] ?? 'none'} is now ${n.says.split(' that says ')[1] ?? 'gone'}.`)
        removed.splice(removed.indexOf(r), 1); added.splice(added.indexOf(n), 1)
      }
    }
  }
  if (removed.length) note.warn.push(`It takes away ${some(removed.map((u) => u.says))}.`)
  if (added.length) say(`It adds ${some(added.map((u) => u.says))}.`)
  const onButtons = (t: string) => [...a.usable, ...b.usable].some((u) => u.says.includes(quote(t)))
  const newText = gone(b.texts, a.texts).filter((t) => !onButtons(t))
  const oldText = gone(a.texts, b.texts).filter((t) => !onButtons(t))
  if (c.before && newText.length === 1 && oldText.length === 1) say(`The words ${quote(oldText[0])} are now ${quote(newText[0])}.`)
  else {
    if (oldText.length) say(`These words are gone: ${some(oldText.map(quote))}.`)
    if (newText.length) say(`New words on the page: ${some(newText.map(quote))}.`)
  }
  const newCalls = gone(b.calls, a.calls)
  const oldCalls = gone(a.calls, b.calls)
  if (oldCalls.length) note.warn.push(`It no longer talks to your server here: ${some(oldCalls)}.`)
  if (newCalls.length) say(`It now talks to ${newCalls[0].startsWith('the ') ? '' : 'a server: '}${some(newCalls)}.`)
  const fns = (x: Facts) => [...x.functions.keys()]
  const kind = (n: string) => (/^[A-Z]/.test(n) ? `the ${n} part` : `"${n}"`)
  const newFns = fns(b).filter((n) => !a.functions.has(n))
  const oldFns = fns(a).filter((n) => !b.functions.has(n))
  const inside = (outer: string, f: Facts) => fns(f).some((n) => n !== outer && f.functions.get(outer)!.includes(f.functions.get(n)!) && a.functions.get(n) !== b.functions.get(n))
  const reworked = fns(b).filter((n) => a.functions.has(n) && a.functions.get(n) !== b.functions.get(n) && !inside(n, b))
  if (oldFns.length) note.warn.push(`It removes ${some(oldFns.map(kind))}.`)
  if (newFns.length) say(`It adds ${some(newFns.map(kind))}.`)
  // Classes that came or went with a whole button are told above.
  const classesOf = (f: Facts, whole: Usable[]) => { const rest = [...f.classes]; for (const u of whole) { const i = rest.indexOf(`className="${u.look}"`); if (i >= 0) rest.splice(i, 1) } return rest }
  const was = classesOf(a, removed), now = classesOf(b, added)
  const looks = gone(now, was).length > 0 || gone(was, now).length > 0
  // Take the looks and the words out. If nothing else differs, the code still does the same.
  const without = (s: string, whole: Usable[]) => whole.reduce((t, u) => t.replace(u.code, ''), s)
  const strip = (s: string) => s.replace(/(className|style)=("[^"]*"|\{\{.*?\}\}|\{[^}]*\})/g, '').replace(/>[^<>{}]*</g, '><').replace(/\s+/g, ' ')
  const works = reworked.filter((n) => strip(without(a.functions.get(n)!, removed)) !== strip(without(b.functions.get(n)!, added)))
  if (works.length && c.before) say(`It changes how ${some(works.map(kind))} work${works.length === 1 ? 's' : ''}.`)
  if (looks) say(`It changes how ${reworked.filter((n) => /^[A-Z]/.test(n)).length ? some(reworked.filter((n) => /^[A-Z]/.test(n)).map(kind)) : 'something'} look${reworked.filter((n) => /^[A-Z]/.test(n)).length > 1 ? '' : 's'}.`)
  const packages = gone(b.packages, a.packages)
  if (packages.length) say(`It uses code from ${some([...new Set(packages)].map(quote))}.`)
  if (c.before) note.warn.push(...renamed(root, c, a, b))
  if (!note.lines.length && !note.warn.length) say('It changes a few small things in the code.')
  return note
}

export function describeEdit(root: string, changes: FileChange[]): ChangeSummary {
  if (!changes.length) return { headline: 'Nothing changed yet', files: [] }
  // Styles and texts last: what your app *does* matters more.
  const rank = (f: string) => (/\.[jt]sx?$/.test(f) ? 0 : 1)
  const files = [...changes].sort((x, y) => rank(x.file) - rank(y.file)).slice(0, 20).map((c) => {
    try { return describeFile(root, c) } catch { return { file: c.file, lines: ['It changed, but WhatsThis could not read it.'], warn: [] } }
  })
  const warns = files.reduce((n, f) => n + f.warn.length, 0)
  const headline = `The last edit changed ${changes.length === 1 ? shortFile(changes[0].file) : `${changes.length} files`}` + (warns ? `, and ${warns === 1 ? 'one thing is' : `${warns} things are`} worth a look` : '')
  return { headline, files }
}

export const changesText = (s: ChangeSummary) => [s.headline + '.', ...s.files.flatMap((f) => ['', f.file, ...f.warn.map((l) => `  ! ${l}`), ...f.lines.map((l) => `  - ${l}`)])].join('\n')
