/**
 * "What if?": how a page copes when the server fails, is slow, sends nothing or says you are logged out.
 * Acted out in the same hidden copy as Break check, so the real server never hears about it.
 */
import { checkPage, describe, linesOf, openCopy, ready, use, wait, SLOW_MS, type CheckOptions, type PartLike, type Trouble } from './check.js'
import { nameOf } from './compare.js'
import type { PageFinding } from './findings.js'

export const TROUBLES: Record<Trouble, string> = {
  fail: 'the server has an error', slow: 'the server is slow', empty: 'the server sends nothing back', loggedout: 'the server says you are logged out',
}
const ORDER: Trouble[] = ['fail', 'slow', 'empty', 'loggedout']

export interface Try {
  before: string[]
  /** Words on the page while it waited, and at the end. */
  during: string[]
  after: string[]
  errors: string[]
  other: string[]
  goes: string[]
  /** Something on the page changed within the first moments. */
  reacted: boolean
  /** The part is still turned off at the end. */
  stuck: boolean
  /** Calls it made, and how many after a second press while waiting. */
  calls: number
  twice: number
}

const MISTAKE = /\bNaN\b|\bundefined\b|\[object Object\]|\bInvalid Date\b/
const BUSY = /loading|please wait|saving|sending|working|processing|submitting|fetching|\.\.\.$|…$/i
const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x))
const quote = (s: string) => `"${s}"`

/** What one try means for the person using the app. Pure, so it is easy to test. */
export function judge(how: Trouble, normal: Try, t: Try, opening = false): { level: PageFinding['level']; line: string } {
  const If = `When ${TROUBLES[how]}`
  if (!t.after.length && normal.after.length) return { level: 'bad', line: `${If}, the whole page goes blank.` }
  const news = minus(t.after, [...t.before, ...normal.after])
  const slip = news.find((l) => MISTAKE.test(l))
  if (slip) return { level: 'bad', line: `${If}, the page shows ${quote(slip)}.` }
  // "Orders so far: 1" that turns into "Orders so far:" has lost its value. That tells nobody anything.
  const bare = (l: string) => l.replace(/[\d.,]+/g, '#')
  const lost = news.map((l) => ({ l, was: normal.after.find((n) => n !== l && !t.after.includes(n) && (n.startsWith(l) || bare(n) === bare(l))) })).filter((x) => x.was)
  const box = t.other.find((o) => /message box|it asks/.test(o))

  if (how === 'slow') {
    if (opening) {
      const missing = minus(normal.after, t.during)
      if (!missing.length || t.during.some((l) => BUSY.test(l) && !normal.after.includes(l)) || t.reacted) return { level: 'good', line: `${If}, the page shows that it is loading.` }
      return { level: 'look', line: `${If}, nothing shows that the page is still loading.` }
    }
    if (t.twice > t.calls && t.calls > 0) return { level: 'bad', line: `${If}, it can be pressed again while it waits, so it runs twice.` }
    if (!t.reacted && !minus(t.during, t.before).length) return { level: 'look', line: `${If}, nothing shows that it is working. People may think it is broken.` }
    const says = minus(t.during, t.before)[0]
    return { level: 'good', line: `${If}, ${says ? `it says ${quote(says)} while it waits` : 'the page shows that it is working'}.` }
  }

  const hang = t.after.find((l) => BUSY.test(l) && !normal.after.includes(l) && !t.before.includes(l)) ?? (opening ? t.after.find((l) => BUSY.test(l) && !normal.after.includes(l)) : undefined)
  if (hang && how !== 'empty') return { level: 'bad', line: `${If}, it stays on ${quote(hang)} forever.` }
  if (t.stuck && how !== 'empty') return { level: 'bad', line: `${If}, it stays turned off, so people can't try again.` }
  if (how === 'empty') {
    if (t.errors.length) return { level: 'bad', line: `${If}, it causes an error: ${t.errors[0]}` }
    const bald = lost.find((x) => x.was!.startsWith(x.l))
    if (bald) return { level: 'look', line: `${If}, "${bald.was}" turns into "${bald.l}".` }
    return { level: 'good', line: `${If}, nothing breaks.` }
  }
  const told = news.find((l) => !BUSY.test(l) && !lost.some((x) => x.l === l))
  if (told) return { level: 'good', line: `${If}, it says ${quote(told)}.` }
  if (box) return { level: 'good', line: `${If}, ${box}.` }
  const away = minus(t.goes, normal.goes)[0]
  if (away) return { level: 'good', line: `${If}, it opens ${away}.` }
  // The same words as after a success, although nothing worked.
  const same = opening ? [] : minus(normal.after, normal.before).filter((l) => t.after.includes(l))
  if (same.length) return { level: 'bad', line: `${If}, it still shows ${quote(same[0])}, as if it had worked.` }
  if (lost.length) return { level: 'look', line: `${If}, "${lost[0].was}" turns into "${lost[0].l}" and nothing says why.` }
  if (opening) {
    const missing = minus(normal.after, t.after)
    if (!missing.length) return { level: 'good', line: `${If}, the page stays the same.` }
    return { level: 'look', line: `${If}, ${quote(missing[0])} is missing and nothing says why.` }
  }
  return { level: 'look', line: `${If}, nothing tells the person that it didn't work.` }
}

const key = (p: PartLike) => `${p.location.file}:${p.location.line}:${p.location.column}`

/** Opens a copy where the server is in trouble from the first moment. */
async function tryOpening(options: CheckOptions, how?: Trouble): Promise<Try & { asked: number }> {
  const copy = await openCopy({ ...options, ...(how ? { pretend: { how, from: 'load' as const } } : {}) })
  try {
    let during: string[] = []
    if (how === 'slow') {
      // Give the app time to start, then look while the server is still "thinking".
      await waitForApp(copy.doc, 3000)
      await wait(700); during = linesOf(copy.doc)
    }
    const spinner = !!copy.doc.querySelector('[aria-busy="true"], [role="progressbar"], [class*="skeleton" i], [class*="spinner" i], [class*="animate-spin"], [class*="animate-pulse"]')
    if (how !== 'slow') { await ready(copy, options); await copy.settle(400) } else await copy.settle(SLOW_MS)
    return { before: [], during, after: copy.log.left ? [] : linesOf(copy.doc), errors: [...copy.log.errors], other: copy.log.other, goes: copy.log.goes, reacted: spinner, stuck: false, calls: 0, twice: 0, asked: copy.log.asked }
  } finally { copy.remove() }
}

async function waitForApp(doc: Document, max: number): Promise<void> {
  const t0 = performance.now()
  while (!linesOf(doc).length && performance.now() - t0 < max) await wait(50)
}

/** Presses one part in a fresh copy. The trouble starts with the press, not before. */
async function tryPart(options: CheckOptions, wanted: PartLike & { nth: number }, how?: Trouble): Promise<Try | null> {
  const copy = await openCopy({ ...options, ...(how ? { pretend: { how, from: 'press' as const } } : {}) })
  try {
    const looks = (p: PartLike & { nth: number }) => [key(p), p.kind, p.nth].join('|')
    const part = describe(await ready(copy, options)).find((p) => looks(p) === looks(wanted))
    if (!part) return null
    const { win, doc, log } = copy
    const el = part.element as any
    const before = linesOf(doc)
    const old = [...log.errors]
    const wasOff = !!el.disabled
    let changes = 0
    const observer = new win.MutationObserver((list: MutationRecord[]) => { changes += list.filter((m) => !(m.type === 'attributes' && m.attributeName === 'value')).length })
    log.pressed = true
    await use(win, el)
    // Filling in a form changes the page too. Only what comes after the press counts.
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true })
    await wait(600)
    const during = linesOf(doc)
    const busy = !el.isConnected || !!el.disabled || !!doc.querySelector('[aria-busy="true"]')
    const reacted = changes > 0 || busy
    const calls = log.calls.length
    if (how === 'slow' && el.isConnected && !el.disabled && calls) { el.tagName === 'FORM' ? el.requestSubmit() : el.click?.(); await wait(150) }
    const twice = log.calls.length
    await copy.settle(400)
    observer.disconnect()
    return {
      before, during, after: log.left ? before : linesOf(doc), errors: log.errors.filter((e) => !old.includes(e)), other: log.other, goes: log.goes,
      reacted, stuck: el.isConnected && !!el.disabled && !wasOff, calls, twice,
    }
  } finally { copy.remove() }
}

const rank = { bad: 0, look: 1, good: 2 }
function finding(base: Omit<PageFinding, 'level' | 'lines' | 'problem'>, verdicts: { level: PageFinding['level']; line: string }[]): PageFinding {
  const sorted = [...verdicts].sort((a, b) => rank[a.level] - rank[b.level])
  const wrong = sorted.filter((v) => v.level !== 'good').map((v) => v.line)
  return { ...base, level: sorted[0]?.level ?? 'good', lines: sorted.map((v) => v.line), problem: wrong.length ? `${base.what[0].toUpperCase()}${base.what.slice(1)} doesn't cope well with server trouble. ${wrong.join(' ')} Handle these cases in a friendly way.` : '' }
}

/** One part: used from its card. */
export async function whatIfPart(options: CheckOptions, loc: string): Promise<PageFinding | null> {
  const first = await openCopy(options)
  let part: (PartLike & { nth: number }) | undefined
  try { part = describe(await ready(first, options)).find((p) => key(p) === loc) } finally { first.remove() }
  if (!part) return null
  const normal = await tryPart(options, part)
  if (!normal) return null
  const base = { what: nameOf(part), loc, ...(part.form ? { form: `${part.form.file}:${part.form.line}:${part.form.column}` } : {}), kind: part.kind, label: part.label, components: part.components }
  if (!normal.calls) return { ...base, level: 'good', lines: ["It doesn't talk to a server, so nothing changes when the server has trouble."], problem: '' }
  const tries = await Promise.all(ORDER.map((how) => tryPart(options, part!, how)))
  return finding(base, ORDER.flatMap((how, i) => (tries[i] ? [judge(how, normal, tries[i]!)] : [])))
}

/** The whole page: opening it, then every part that talks to a server (six at most). */
export async function whatIfPage(options: CheckOptions, onStep: (text: string) => void): Promise<{ findings: PageFinding[]; skipped: number }> {
  const findings: PageFinding[] = []
  onStep('Opening the page while the server is in trouble...')
  const normal = await tryOpening(options)
  if (normal.asked) {
    const tries = await Promise.all(ORDER.map((how) => tryOpening(options, how)))
    findings.push(finding({ what: 'opening this page' }, ORDER.map((how, i) => judge(how, normal, tries[i], true))))
  }
  if (options.signal?.aborted) return { findings, skipped: 0 }
  onStep('Finding the parts that talk to a server...')
  const page = await checkPage(options)
  const talk = page.parts.filter((p) => p.calls.length && !p.disabled && !p.via)
  for (const [i, p] of talk.slice(0, 6).entries()) {
    if (options.signal?.aborted) break
    onStep(`Trying ${nameOf(p)} (${i + 1} of ${Math.min(6, talk.length)})...`)
    const f = await whatIfPart(options, p.loc)
    if (f) findings.push(f)
  }
  return { findings: findings.sort((a, b) => rank[a.level] - rank[b.level]), skipped: Math.max(0, talk.length - 6) }
}
