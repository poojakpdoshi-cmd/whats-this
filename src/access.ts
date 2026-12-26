/** Can everyone use it? The most common accessibility problems on the page you see, in plain words. Only looks. */
import type { PartLike } from './check.js'
import { nameOf } from './compare.js'
import type { PageFinding } from './findings.js'

export interface AccessDeps { inspect: (el: Element) => PartLike | null; attribute: string }

type Rgba = [number, number, number, number]
const lum = ([r, g, b]: Rgba | number[]) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
export const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const over = (top: Rgba, under: number[]): Rgba => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as unknown as Rgba

/** Any CSS color, oklch() and friends too, as red, green, blue. The browser's own painter does the sums. */
function colorReader(doc: Document): ((c: string) => Rgba | null) {
  const cache = new Map<string, Rgba | null>()
  let pen: CanvasRenderingContext2D | null = null
  try { const c = doc.createElement('canvas'); c.width = c.height = 1; pen = c.getContext('2d', { willReadFrequently: true }) } catch { /* no canvas */ }
  return (color) => {
    if (cache.has(color)) return cache.get(color)!
    let out: Rgba | null = null
    const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(color)
    if (m) out = [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
    else if (pen) { pen.clearRect(0, 0, 1, 1); pen.fillStyle = '#000'; pen.fillStyle = color; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; out = [d[0], d[1], d[2], d[3] / 255] }
    cache.set(color, out)
    return out
  }
}

/** What a screen reader would call it. */
function nameFor(el: Element): string {
  const by = el.getAttribute('aria-labelledby')
  const labels = [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent ?? '').join(' ')
  const inner = [...el.querySelectorAll('img[alt], svg title, [aria-label]')].map((x) => x.getAttribute('alt') ?? x.getAttribute('aria-label') ?? x.textContent ?? '').join(' ')
  return [el.getAttribute('aria-label'), by && by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' '), labels, el.getAttribute('title'), /^(INPUT)$/.test(el.tagName) && /^(submit|button|reset)$/.test((el as HTMLInputElement).type) ? (el as HTMLInputElement).value || (el as HTMLInputElement).type : '', /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? '' : el.textContent, inner].filter(Boolean).join(' ').trim()
}

export function accessCheck(doc: Document, parts: PartLike[], deps: AccessDeps): PageFinding[] {
  const win = doc.defaultView as any
  const style = (el: Element) => win.getComputedStyle(el) as CSSStyleDeclaration
  const out: PageFinding[] = []
  const seen = new Set<string>()
  const add = (level: PageFinding['level'], el: Element | null, line: string, ask: string) => {
    const p = el && deps.inspect(el)
    const base = p ? { what: nameOf(p), loc: `${p.location.file}:${p.location.line}:${p.location.column}`, kind: p.kind, label: p.label, components: p.components } : { what: 'this page' }
    const id = `${base.what}|${(base as any).loc}|${line.replace(/[\d.]+/g, '#')}`
    if (seen.has(id)) return
    seen.add(id)
    const there = (base as any).loc && out.find((f) => f.loc === (base as any).loc)
    if (there) { there.lines.push(line); there.problem += ` ${line} ${ask}`; if (level === 'bad') there.level = 'bad'; return }
    out.push({ ...base, level, lines: [line], problem: `${line} ${ask}` })
  }
  const shown = (el: Element) => { if (el.closest('[aria-hidden="true"], [hidden], whats-this-overlay')) return false; const r = el.getBoundingClientRect(); const s = style(el); return s.display !== 'none' && s.visibility !== 'hidden' && (r.width > 0 || !win.innerWidth || r.height > 0) }
  const mine = [...doc.querySelectorAll(`[${deps.attribute}]`)].filter(shown)

  if (!doc.documentElement.lang) add('look', null, 'The page doesn\'t say which language it is in, so screen readers may read it with the wrong voice.', 'Add lang="en" (or your language) to the <html> tag.')
  if (!doc.title.trim()) add('look', null, 'The page has no title for the browser tab.', 'Give the page a short title.')
  const heads = [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((h) => shown(h))
  if (heads.length && !heads.some((h) => h.tagName === 'H1')) add('look', heads[0], 'The page has no main heading (h1).', 'Make the page\'s main heading an h1.')
  heads.forEach((h, i) => { const was = i ? Number(heads[i - 1].tagName[1]) : 0; const now = Number(h.tagName[1]); if (was && now > was + 1) add('look', h, `It is a level ${now} heading right after a level ${was} one, which confuses screen readers.`, 'Use heading levels in order.') })
  const ids = new Map<string, Element>()
  for (const el of doc.querySelectorAll('[id]')) { if (el.closest('svg, whats-this-overlay')) continue; if (ids.has(el.id) && el.id) add('look', el.closest(`[${deps.attribute}]`), `Two parts have the same id ("${el.id.slice(0, 30)}"), so labels and links can point to the wrong one.`, 'Give each part its own id.'); ids.set(el.id, el) }

  for (const el of mine) {
    if (el.tagName === 'IMG' && !el.hasAttribute('alt') && !/^(presentation|none)$/.test(el.getAttribute('role') ?? '')) add('bad', el, 'It has no description, so people who can\'t see it get nothing.', 'Add an alt text that says what it shows, or alt="" if it is only decoration.')
    if (Number(el.getAttribute('tabindex')) > 0) add('look', el, 'The Tab key jumps to it out of order.', 'Use tabindex 0 or none.')
  }
  for (const p of parts) {
    const el = p.element
    if (!shown(el) || el.closest('whats-this-overlay')) continue
    const tag = el.tagName
    const field = /^(INPUT|SELECT|TEXTAREA)$/.test(tag) && !/^(submit|button|reset|image|hidden)$/.test((el as HTMLInputElement).type)
    if (field && !nameFor(el)) add('bad', el, (el as HTMLInputElement).placeholder ? 'It has no label. The grey hint goes away when you type, and some screen readers skip it.' : 'It has no label, so nobody knows what to type.', 'Add a <label> for it, or an aria-label.')
    if ((/^(BUTTON|A)$/.test(tag) || el.getAttribute('role') === 'button') && !nameFor(el)) add('bad', el, 'It only has an icon and no name, so a screen reader just says "button".', 'Add an aria-label that says what it does.')
    const usable = /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY|LABEL|OPTION|FORM|DETAILS|VIDEO|AUDIO)$/.test(tag) || (el.hasAttribute('role') && el.hasAttribute('tabindex'))
    // A big box that closes on a click, with a real button inside, is fine.
    if (!usable && !el.querySelector('button, a[href], input, select, textarea') && (el as any)[Object.keys(el).find((k) => k.startsWith('__reactProps$')) ?? '']?.onClick) add('bad', el, 'It reacts to clicks but isn\'t a button, so people using a keyboard can\'t reach it.', 'Make it a real <button>.')
  }

  // --- words that are hard to read ---
  const read = colorReader(doc)
  const under = (el: Element): number[] | null => {
    const layers: Rgba[] = []
    for (let up: Element | null = el; up; up = up.parentElement) {
      const s = style(up)
      if (s.backgroundImage && s.backgroundImage !== 'none' || Number(s.opacity) < 1 || (s.mixBlendMode && s.mixBlendMode !== 'normal') || (s.filter && s.filter !== 'none')) return null
      const c = read(s.backgroundColor)
      if (!c) return null
      if (c[3] > 0) layers.push(c)
      if (c[3] === 1) break
    }
    let base: number[] = style(doc.documentElement).colorScheme.includes('dark') && win.matchMedia?.('(prefers-color-scheme: dark)').matches ? [18, 18, 18] : [255, 255, 255]
    for (const l of layers.reverse()) base = over(l, base)
    return base
  }
  for (const el of mine) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || (el as any).disabled || el.closest('[disabled], [aria-disabled="true"]') || !el.getBoundingClientRect().width) continue
    const s = style(el)
    const ink = read(s.color)
    const paper = ink && under(el)
    if (!ink || !paper || /text/.test((s as any).webkitBackgroundClip ?? '')) continue
    // Something laid on top or behind with position: absolute can't be worked out from the colors alone.
    const r = el.getBoundingClientRect()
    const top = doc.elementsFromPoint?.(r.left + r.width / 2, r.top + r.height / 2) ?? []
    const mineAt = top.indexOf(el)
    if (mineAt >= 0 && top.slice(mineAt + 1).some((x) => !x.contains(el) && !el.contains(x) && !x.closest('whats-this-overlay'))) continue
    const ratio = contrast(over(ink, paper), paper)
    const size = parseFloat(s.fontSize)
    const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5
    if (ratio < need - 0.05) add(ratio < 3 ? 'bad' : 'look', el, `Its words are hard to read: the color is too close to the background (${ratio.toFixed(1)} to 1, and ${need} to 1 is the usual minimum).`, 'Use a darker or lighter color for the words.')
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'bad' ? -1 : 1)).slice(0, 25)
}
