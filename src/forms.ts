/** "Do the forms cope?": sends each form empty, with odd input and twice, in hidden copies. Nothing reaches your server. */
import { fillForm, linesOf, openCopy, ready, setValue, wait, type CheckOptions, type PartLike } from './check.js'
import { nameOf } from './compare.js'
import type { PageFinding } from './findings.js'

export type FormTry = 'normal' | 'empty' | 'spaces' | 'email' | 'number' | 'long' | 'twice' | 'fail'
export interface FormResult {
  /** How often it was sent off: to a server, or into the browser's storage. */
  sent: number
  /** The browser itself said "please fill this in", or the button is turned off. */
  blocked: boolean
  errors: string[]
  /** New words on the page. */
  news: string[]
  /** The page got wider than the screen. */
  wide: boolean
  /** The boxes were empty again at the end, and still there. */
  cleared: boolean
  /** The box this try was about. */
  field?: string
}
export const ODD_TEXT = `Zoë "O'Neil" <b>हिन्दी</b> 🙂 ${'verylongword'.repeat(20)}`

/** What the tries mean. Pure, so it is easy to test. */
export function judgeForm(r: Partial<Record<FormTry, FormResult | null>>): { level: PageFinding['level']; lines: string[] } {
  const bad: string[] = [], look: string[] = [], good: string[] = []
  const normal = r.normal
  const sends = !!normal?.sent
  const e = r.empty
  if (e?.errors.length) bad.push(`Sent empty, it causes an error: ${e.errors[0]}`)
  else if (e?.sent) bad.push('It can be sent with nothing filled in.')
  else if (e && sends) good.push(e.blocked ? "It can't be sent empty." : e.news.length ? `Sent empty, it says "${e.news[0]}".` : '')
  if (e && sends && !e.sent && !e.blocked && !e.news.length && !e.errors.length) look.push('Sent empty, nothing happens and nothing says why.')
  if (r.spaces?.sent && !e?.sent) look.push(`Only spaces count as filled in${r.spaces.field ? ` ("${r.spaces.field}")` : ''}.`)
  if (r.email?.sent) look.push(`"${r.email.field}" takes "asha@", which is not an email address.`)
  if (r.number?.sent) look.push(`"${r.number.field}" takes -5.`)
  const l = r.long
  if (l?.errors.length && !normal?.errors.length) bad.push(`Long text with quotes, Hindi and a smiley causes an error: ${l.errors[0]}`)
  else if (l?.wide && !normal?.wide) look.push('A very long word pushes the page wider than the screen.')
  else if (l) good.push('Quotes, Hindi, smileys and long text are fine.')
  if (r.twice && r.twice.sent > Math.max(1, normal?.sent ?? 1)) bad.push(`Pressed twice quickly, it is sent ${r.twice.sent} times.`)
  else if (r.twice && sends) good.push('Pressed twice quickly, it is still sent once.')
  if (r.fail?.cleared) look.push('When the server fails, what people typed is gone.')
  else if (r.fail && sends) good.push('When the server fails, what people typed is still there.')
  return { level: bad.length ? 'bad' : look.length ? 'look' : 'good', lines: [...bad, ...look, ...good.filter(Boolean)] }
}

interface Found { at: string; nth: number; info: PartLike; kinds: FormTry[] }
const at = (p: PartLike) => `${p.location.file}:${p.location.line}:${p.location.column}`
const words = (el: any): string => (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.placeholder || el.name || el.type || 'a box').replace(/\s+/g, ' ').trim().slice(0, 40)
const texty = (el: any) => el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|)$/.test(el.type))
const free = (el: any) => !el.disabled && !el.readOnly
const boxes = (form: any) => ([...form.elements] as any[]).filter(free)
const mailLike = (el: any) => (el.type === 'email' ? el.form.noValidate : texty(el) && /e-?mail/i.test(`${el.name} ${el.id} ${el.placeholder} ${words(el)}`))

function formsOf(doc: Document, inspect: (el: Element) => PartLike | null): { form: any; at: string; nth: number; info: PartLike }[] {
  const seen = new Map<string, number>()
  return [...doc.querySelectorAll('form')].flatMap((form) => {
    const info = inspect(form)
    if (!info || !form.getClientRects().length) return []
    const nth = seen.get(at(info)) ?? 0
    seen.set(at(info), nth + 1)
    return [{ form, at: at(info), nth, info }]
  })
}

async function tryForm(options: CheckOptions, inspect: (el: Element) => PartLike | null, wanted: Found, how: FormTry): Promise<FormResult | null> {
  const copy = await openCopy({ ...options, ...(how === 'fail' ? { pretend: { how: 'fail' as const, from: 'press' as const } } : {}) })
  try {
    await ready(copy, options)
    const { win, doc, log } = copy
    const form = formsOf(doc, inspect).find((f) => f.at === wanted.at && f.nth === wanted.nth)?.form
    if (!form) return null
    const old = [...log.errors]
    let field: string | undefined
    if (how !== 'empty') {
      await fillForm(win, form)
      const put = async (el: any, value: string) => { field ??= words(el); setValue(win, el, el.maxLength > 0 ? value.slice(0, el.maxLength) : value); await wait(0) }
      for (const el of boxes(form)) {
        if (how === 'spaces' && texty(el) && !mailLike(el)) await put(el, '   ')
        if (how === 'long' && texty(el) && !mailLike(el)) await put(el, ODD_TEXT)
        if (how === 'email' && mailLike(el)) await put(el, 'asha@')
        if (how === 'number' && el.type === 'number') await put(el, '-5')
      }
      await wait(50)
    }
    const before = linesOf(doc)
    const button = boxes(form).find((b) => b.type === 'submit' || b.type === 'image') ?? ([...form.elements] as any[]).find((b) => b.type === 'submit')
    const off = !!button?.disabled
    const blocked = off || (!form.noValidate && !form.checkValidity())
    const typed = boxes(form).filter((el) => (texty(el) || /^(email|tel|url)$/.test(el.type)) && el.value.trim())
    const stored = () => log.other.filter((o) => /it saves "|it sends the form/.test(o)).length
    log.pressed = true
    if (!blocked) {
      const send = () => { if (!form.isConnected || (button && button.disabled)) return; button ? button.click() : form.requestSubmit() }
      send()
      if (how === 'twice') { await wait(30); send() }
      await copy.settle(500)
    }
    return {
      sent: Math.max(log.calls.filter((c) => c.held).length, stored()), blocked, errors: log.errors.filter((x) => !old.includes(x)),
      news: log.left ? [] : linesOf(doc).filter((x) => !before.includes(x)), wide: (doc.scrollingElement?.scrollWidth ?? 0) > win.innerWidth + 2,
      cleared: typed.length > 0 && !log.left && typed.every((el) => el.isConnected && !el.value.trim()), field,
    }
  } finally { copy.remove() }
}

export async function formCheck(options: CheckOptions, inspect: (el: Element) => PartLike | null, onStep: (text: string) => void): Promise<{ findings: PageFinding[]; skipped: number }> {
  const first = await openCopy(options)
  let found: Found[]
  try {
    await ready(first, options)
    found = formsOf(first.doc, inspect).map(({ form, at, nth, info }) => {
      const all = boxes(form)
      const text = all.some((el) => texty(el) && !mailLike(el))
      return { at, nth, info, kinds: ['empty', ...(text ? ['spaces', 'long'] as const : []), ...(all.some(mailLike) ? ['email'] as const : []), ...(all.some((el) => el.type === 'number') ? ['number'] as const : []), 'twice', 'fail'] }
    })
  } finally { first.remove() }
  const findings: PageFinding[] = []
  for (const [i, f] of found.slice(0, 5).entries()) {
    if (options.signal?.aborted) break
    onStep(`Trying ${nameOf(f.info)} (${i + 1} of ${Math.min(5, found.length)})...`)
    const base = { what: nameOf(f.info), loc: f.at, kind: f.info.kind, label: f.info.label, components: f.info.components }
    const normal = await tryForm(options, inspect, f, 'normal')
    if (!normal) continue
    const kinds = normal.sent ? f.kinds : f.kinds.filter((k) => k === 'long' || k === 'empty')
    const tries = await Promise.all(kinds.map((k) => tryForm(options, inspect, f, k)))
    const j = judgeForm({ normal, ...Object.fromEntries(kinds.map((k, n) => [k, tries[n]])) })
    if (!normal.sent) j.lines.push('It sends nothing to a server, so the other tries make no difference.')
    findings.push({ ...base, ...j, problem: j.level === 'good' ? '' : `${nameOf(f.info)[0].toUpperCase()}${nameOf(f.info).slice(1)} does not cope with odd input. ${j.lines.join(' ')} Check what people type before it is sent, and say in friendly words what is wrong.` })
  }
  const rank = { bad: 0, look: 1, good: 2 }
  return { findings: findings.sort((a, b) => rank[a.level] - rank[b.level]), skipped: Math.max(0, found.length - 5) }
}
