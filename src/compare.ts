/**
 * Break check, the comparing half: what each part of a page did before an edit
 * against what it does now, said in plain words. No browser needed, so it is easy to test.
 */
import { shortFile } from './loc.js'

export interface CheckCall {
  method: string
  url: string
  /** Not sent: WhatsThis answered it itself, so nothing was saved, ordered or deleted. */
  held: boolean
  status: number | null
  /** What it would have sent, one short value per field. Private-looking fields are hidden. */
  sends?: Record<string, string>
}

export interface PartResult {
  file: string
  loc: string
  form?: string
  kind: string
  label: string
  components: string[]
  /** 0 for the first part that looks exactly like this, 1 for the second... */
  nth: number
  /** The part that has to be pressed first, for something inside a pop-up. */
  via?: string
  viaLoc?: string
  disabled: boolean
  calls: CheckCall[]
  /** Words that appeared on the screen, and words that went away. */
  shows: string[]
  hides: string[]
  /** Page addresses it opens. */
  goes: string[]
  /** Anything else you would notice: a message box, a copy to the clipboard, something saved in the browser. */
  other: string[]
  errors: string[]
}

export interface PageSnapshot {
  path: string
  at: string
  parts: PartResult[]
  text: string[]
  errors: string[]
  /** Parts left out because the page has more than the limit. */
  skipped: number
}

export interface Finding {
  level: 'broke' | 'changed' | 'new'
  /** 'a button that says "Pay"' */
  what: string
  /** Plain sentences, the most important first. */
  lines: string[]
  loc?: string
  form?: string
  kind?: string
  label?: string
  components?: string[]
}

export const nameOf = (p: { kind: string; label: string }) => (p.label ? `${p.kind} that says "${p.label}"` : p.kind)

/** The same, with how to get to it. */
const named = (p: PartResult) => (p.via ? `${nameOf(p)} (after you press ${p.via})` : nameOf(p))
const own = (p: PartResult) => p.components.at(-1) ?? ''
const noDigits = (s: string) => s.replace(/\d+/g, '#')

/** Lines move and words change, so try the surest match first and loosen from there. */
export function matchParts(before: PartResult[], after: PartResult[]): Map<PartResult, PartResult> {
  const pairs = new Map<PartResult, PartResult>()
  const taken = new Set<PartResult>()
  const rules: ((a: PartResult, b: PartResult) => boolean)[] = [
    (a, b) => a.file === b.file && a.kind === b.kind && a.label === b.label && own(a) === own(b) && a.nth === b.nth,
    (a, b) => a.kind === b.kind && !!a.label && a.label === b.label && a.nth === b.nth,
    (a, b) => a.file === b.file && a.kind === b.kind && own(a) === own(b) && noDigits(a.label) === noDigits(b.label),
  ]
  for (const rule of rules) {
    const same = (a: PartResult, b: PartResult) => !a.via === !b.via && rule(a, b)
    for (const a of before) {
      if (pairs.has(a)) continue
      const b = after.find((x) => !taken.has(x) && same(a, x))
      if (b) { pairs.set(a, b); taken.add(b) }
    }
  }
  // Last resort: the only one of its kind left in the same part of the app was probably reworded.
  for (const a of before) {
    if (pairs.has(a)) continue
    const like = (x: PartResult) => x.file === a.file && x.kind === a.kind && own(x) === own(a) && !x.via === !a.via
    const left = after.filter((x) => !taken.has(x) && like(x))
    if (left.length === 1 && before.filter((x) => !pairs.has(x) && like(x)).length === 1) { pairs.set(a, left[0]); taken.add(left[0]) }
  }
  return pairs
}

const callName = (c: CheckCall) => `${c.method} ${c.url}`
const didAnything = (p: PartResult) => !!(p.calls.length || p.shows.length || p.hides.length || p.goes.length || p.other.length)
const quote = (list: string[]) => list.slice(0, 3).map((s) => `"${s}"`).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '')
const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x))
const EMPTY = /^(null|undefined|NaN|""|\(nothing\))$/

function countCalls(p: PartResult): Map<string, CheckCall[]> {
  const out = new Map<string, CheckCall[]>()
  for (const c of p.calls) out.set(callName(c), [...(out.get(callName(c)) ?? []), c])
  return out
}

/** What a page shows when the code lost a value: "Rs NaN", "Hello undefined". */
const MISTAKE = /\bNaN\b|\bundefined\b|\[object Object\]|\bInvalid Date\b/

function comparePart(a: PartResult, b: PartResult, textNow: string[]): Finding | null {
  const broke: string[] = []
  const changed: string[] = []

  const newErrors = minus(b.errors, a.errors)
  if (newErrors.length && !a.errors.length) broke.push(`It now causes an error: ${newErrors[0]}`)
  else if (newErrors.length) changed.push(`It causes a different error now: ${newErrors[0]}`)
  if (b.disabled && !a.disabled) broke.push("You can't press it any more: it is turned off.")

  const was = countCalls(a)
  const now = countCalls(b)
  const nothingNow = didAnything(a) && !didAnything(b)
  for (const [name, list] of was) {
    const today = now.get(name)
    if (!today) { broke.push(`It no longer talks to your server (${name}).`); continue }
    if (today.length > list.length) broke.push(`It now talks to your server ${today.length} times instead of ${list.length} (${name}), so things may be saved twice.`)
    const ok = (c: CheckCall) => c.status != null && c.status < 400
    if (!list[0].held && ok(list[0]) && !ok(today[0])) broke.push(`Your server used to answer ${name}. Now ${today[0].status ? `it answers with a problem (${today[0].status})` : "it doesn't answer"}.`)
    const old = list[0].sends ?? {}
    const cur = today[0].sends ?? {}
    for (const key of Object.keys(old)) {
      if (!(key in cur)) broke.push(`It no longer sends "${key}" to your server.`)
      else if (old[key] !== cur[key]) (EMPTY.test(cur[key]) ? broke : changed).push(`It now sends ${key} = ${cur[key]} instead of ${old[key]}.`)
    }
    for (const key of Object.keys(cur)) if (!(key in old)) changed.push(`It now also sends "${key}" to your server.`)
  }
  for (const name of now.keys()) if (!was.has(name)) changed.push(`It now also talks to your server: ${name}.`)

  const lostGoes = minus(a.goes, b.goes)
  const newGoes = minus(b.goes, a.goes)
  if (lostGoes.length) (newGoes.length ? changed : broke).push(newGoes.length ? `It now opens ${newGoes[0]} instead of ${lostGoes[0]}.` : `It no longer opens ${lostGoes[0]}.`)
  else if (newGoes.length) changed.push(`It now also opens ${newGoes[0]}.`)

  // Its own words changing is a small thing. What it makes appear is not.
  const words = (p: PartResult, list: string[]) => list.filter((t) => t !== p.label)
  const lostShows = minus(words(a, a.shows), b.shows)
  const newShows = minus(words(b, b.shows), a.shows)
  const slip = newShows.find((t) => MISTAKE.test(t))
  if (slip) broke.push(`It now shows "${slip}"${lostShows.length ? ` instead of ${quote(lostShows)}` : ''}.`)
  else if (lostShows.length) (newShows.length ? changed : broke).push(newShows.length ? `It now shows ${quote(newShows)} instead of ${quote(lostShows)}.` : `It no longer shows ${quote(lostShows)}.`)
  else if (newShows.length) changed.push(`It now also shows ${quote(newShows)}.`)
  // Words that the edit took off the page itself are told once, for the page.
  const lostHides = minus(words(a, a.hides), b.hides).filter((t) => textNow.includes(t))
  if (lostHides.length && !lostShows.length && !newShows.length) broke.push(`It no longer clears ${quote(lostHides)} from the screen.`)

  for (const o of minus(a.other, b.other)) broke.push(`It used to do this, and now it doesn't: ${o}.`)
  for (const o of minus(b.other, a.other)) changed.push(`It now also does this: ${o}.`)
  if (nothingNow && !b.errors.length) broke.unshift('Nothing happens any more when you use it.')
  if (a.label !== b.label && noDigits(a.label) !== noDigits(b.label)) changed.push(`Its words changed from "${a.label}" to "${b.label}".`)
  else if (a.label !== b.label) changed.push(`It now says "${b.label}" instead of "${a.label}".`)

  if (!broke.length && !changed.length) return null
  return { level: broke.length ? 'broke' : 'changed', what: named(a.label ? a : b), lines: [...broke, ...changed], ...where(b) }
}

const where = (p: PartResult) => ({ loc: p.loc, form: p.form, kind: p.kind, label: p.label, components: p.components })

export function comparePages(before: PageSnapshot, after: PageSnapshot): Finding[] {
  const out: Finding[] = []
  const page = 'this page'
  if (!after.parts.length && !after.text.length && (before.parts.length || before.text.length)) {
    return [{ level: 'broke', what: page, lines: ['The whole page is empty now.', ...after.errors.slice(0, 2).map((e) => `The error is: ${e}`)] }]
  }
  const newErrors = minus(after.errors, before.errors)
  if (newErrors.length) out.push({ level: 'broke', what: page, lines: [`Opening the page now causes an error: ${newErrors[0]}`] })

  const pairs = matchParts(before.parts, after.parts)
  for (const a of before.parts) {
    const b = pairs.get(a)
    if (b) { const f = comparePart(a, b, after.text); if (f) out.push(f) }
    // Past the limit a part may still be there, so don't claim that it's gone.
    else if (!after.skipped) out.push({ level: 'broke', what: named(a), lines: [a.via ? 'It no longer shows up.' : 'It is gone from this page.'], ...where(a) })
  }
  const known = new Set(pairs.values())
  if (!before.skipped) for (const b of after.parts) if (!known.has(b)) out.push({ level: 'new', what: named(b), lines: ['This is new on the page.'], ...where(b) })

  const labels = (s: PageSnapshot) => s.parts.map((p) => p.label)
  const lost = minus(before.text, [...after.text, ...labels(before)])
  const added = minus(after.text, [...before.text, ...labels(after)])
  const slip = added.find((t) => MISTAKE.test(t))
  if (slip) out.unshift({ level: 'broke', what: page, lines: [`It now shows "${slip}"${lost.length ? ` instead of ${quote(lost)}` : ''}. That usually means the code lost a value.`] })
  else if (lost.length) out.push({ level: 'changed', what: page, lines: [added.length ? `It now shows ${quote(added)} instead of ${quote(lost)}.` : `It no longer shows ${quote(lost)}.`] })
  else if (added.length) out.push({ level: 'new', what: page, lines: [`It now also shows ${quote(added)}.`] })

  const rank = { broke: 0, changed: 1, new: 2 }
  return out.sort((x, y) => rank[x.level] - rank[y.level])
}

/**
 * Some things differ on every run (a clock, a random id). Keep only what two runs after
 * the edit agree on, so WhatsThis doesn't call those broken.
 */
export function steady(first: Finding[], second: Finding[]): Finding[] {
  const out: Finding[] = []
  for (const f of first) {
    const twin = second.find((s) => s.what === f.what && s.loc === f.loc)
    if (!twin) continue
    const lines = f.lines.filter((l) => twin.lines.includes(l))
    if (lines.length) out.push({ ...f, level: f.level === 'broke' && twin.level === 'broke' ? 'broke' : f.level === 'new' ? 'new' : 'changed', lines })
  }
  return out
}

export function headline(findings: Finding[], checked: number): string {
  const n = (level: Finding['level']) => findings.filter((f) => f.level === level).length
  const broke = n('broke')
  const changed = n('changed')
  const things = (k: number) => `${k} thing${k === 1 ? '' : 's'}`
  if (broke) return `${things(broke)} stopped working` + (changed ? `, ${changed} changed` : '')
  if (changed) return `Nothing stopped working, ${things(changed)} changed`
  return `All ${checked} parts still work the same`
}

export const placeOf = (loc: string) => { const m = loc.match(/^(.*):(\d+):\d+$/); return m ? `${shortFile(m[1])}, line ${m[2]}` : loc }
