/** Phone check: opens the page in a hidden copy as wide as a small phone and looks for what doesn't fit. */
import { openCopy, ready, type CheckOptions, type PartLike } from './check.js'
import { nameOf } from './compare.js'
import type { PageFinding } from './findings.js'

export const PHONE = { width: 360, height: 740 }
/** The smallest size the web's accessibility rules (WCAG 2.2) allow for something you tap. */
const MIN_TAP = 24

export interface PhoneDeps { inspect: (el: Element) => PartLike | null; attribute: string }

export async function phoneCheck(options: CheckOptions, deps: PhoneDeps): Promise<PageFinding[]> {
  const copy = await openCopy({ ...options, size: PHONE })
  try {
    const parts = await ready(copy, options)
    await copy.settle(300)
    return look(copy.win, copy.doc, parts, deps)
  } finally { copy.remove() }
}

const at = (p: PartLike) => ({ what: nameOf(p), loc: `${p.location.file}:${p.location.line}:${p.location.column}`, kind: p.kind, label: p.label, components: p.components })

export function look(win: any, doc: Document, parts: PartLike[], deps: PhoneDeps): PageFinding[] {
  const out: PageFinding[] = []
  const width = win.innerWidth as number
  const style = (el: Element) => win.getComputedStyle(el) as CSSStyleDeclaration
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = style(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0 }
  const seen = new Set<string>()
  const add = (kind: string, level: PageFinding['level'], el: Element, line: string) => {
    const info = deps.inspect(el)
    if (!info) return
    const base = at(info)
    // One line for a part that is drawn many times.
    if (seen.has(kind + base.loc)) return
    seen.add(kind + base.loc)
    const there = out.find((f) => f.loc === base.loc)
    if (there) { there.lines.push(line); there.problem += ` ${line}`; if (level === 'bad') there.level = 'bad'; return }
    out.push({ ...base, level, lines: [line], problem: `On a phone (${width} pixels wide): ${line}` })
  }

  const meta = doc.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? ''
  if (!/width\s*=\s*device-width/.test(meta)) out.push({ level: 'bad', what: 'this page', lines: ['It has no "viewport" line, so phones show it tiny, like a computer screen.'], problem: 'My page has no <meta name="viewport" content="width=device-width, initial-scale=1"> line, so phones show it tiny. Add it to the head of the page.' })
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\s*(,|$)/.test(meta)) out.push({ level: 'look', what: 'this page', lines: ["People can't zoom in, which some need to read it."], problem: 'My viewport line stops people from zooming in. Allow zooming.' })

  // --- too wide ---
  const scrolls = (el: Element) => { for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) if (/auto|scroll/.test(style(up).overflowX)) return true; return false }
  const tagged = [...doc.querySelectorAll(`[${deps.attribute}]`)].filter((el) => el !== doc.body && el !== doc.documentElement && visible(el))
  const over = tagged.filter((el) => { const r = el.getBoundingClientRect(); return r.right > width + 2 && r.left < width && !scrolls(el) && style(el).position !== 'fixed' })
  const pageScrolls = (doc.scrollingElement?.scrollWidth ?? 0) > width + 1
  // The innermost one is the cause. The boxes around it only stretch along.
  const cause = over.filter((el) => !over.some((x) => x !== el && el.contains(x) && x.getBoundingClientRect().right >= el.getBoundingClientRect().right - 1))
  for (const el of cause.slice(0, 6)) {
    const px = Math.round(el.getBoundingClientRect().right - width)
    if (px < 3) continue
    add('wide', 'bad', el, pageScrolls ? `It sticks out ${px} pixels on the right, so the whole page slides sideways.` : `${px} pixels of it are cut off on the right.`)
  }

  // --- too small to tap ---
  for (const p of parts) {
    const el = p.element as HTMLElement
    if (!visible(el) || el.tagName === 'FORM' || (el as HTMLInputElement).disabled) continue
    const label = (el as HTMLInputElement).labels?.[0] ?? null
    const boxes = [el, ...(label ? [label] : [])].map((x) => x.getBoundingClientRect())
    const w = Math.max(...boxes.map((r) => r.width)), h = Math.max(...boxes.map((r) => r.height))
    // A link inside a sentence is as high as the sentence, and that is fine.
    const inText = style(el).display === 'inline' && [...(el.parentElement?.childNodes ?? [])].some((n) => n.nodeType === 3 && n.textContent!.trim().length > 1)
    if ((w < MIN_TAP || h < MIN_TAP) && !inText) add('tap', 'look', el, `It is only ${Math.round(w)} by ${Math.round(h)} pixels, so it is easy to miss with a thumb. Aim for 44 by 44.`)
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|range|color|submit|button)$/.test((el as HTMLInputElement).type) && parseFloat(style(el).fontSize) < 16) add('zoom', 'look', el, 'Its text is smaller than 16 pixels, so iPhones zoom in when you tap it.')
  }

  // --- text that can't be read ---
  for (const el of tagged) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
    if (!own) continue
    const s = style(el)
    const hides = (v: string) => v === 'hidden' || v === 'clip'
    const h = el as HTMLElement
    if (hides(s.overflowX) && s.textOverflow !== 'ellipsis' && h.scrollWidth > h.clientWidth + 2 && h.clientWidth > 1) add('cut', 'bad', el, 'Its text is cut off at the side.')
    else if (hides(s.overflowY) && h.scrollHeight > h.clientHeight + 6 && h.clientHeight > 1 && !(s as any).webkitLineClamp?.match(/^\d/)) add('cut', 'bad', el, 'Its text is cut off at the bottom.')
    if (parseFloat(s.fontSize) < 11) add('tiny', 'look', el, `Its text is very small (${Math.round(parseFloat(s.fontSize) * 10) / 10} pixels).`)
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'bad' ? -1 : 1)).slice(0, 25)
}
