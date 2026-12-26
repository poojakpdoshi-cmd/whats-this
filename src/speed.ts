/** "Why does it feel slow?": pictures that are too big, slow or repeated server calls, and a page that jumps. Only looks. */
import type { PartLike } from './check.js'
import { nameOf } from './compare.js'
import type { PageFinding } from './findings.js'
import { cleanUrl } from './recorder.js'

export interface Loaded { url: string; kind: string; ms: number; bytes: number }
export interface SpeedDeps { inspect: (el: Element) => PartLike | null; ignorePrefix: string[] }

const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`)
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`

/** Server calls since the page opened. Pure, so it is easy to test. */
export function judgeCalls(list: Loaded[]): PageFinding[] {
  const out: PageFinding[] = []
  const calls = new Map<string, Loaded[]>()
  for (const l of list) if (l.kind === 'fetch' || l.kind === 'xmlhttprequest') calls.set(l.url, [...(calls.get(l.url) ?? []), l])
  for (const [url, all] of calls) {
    const lines: string[] = []
    const slow = Math.max(...all.map((l) => l.ms))
    if (slow > 1000) lines.push(`It took ${secs(slow)} to answer.`)
    // React runs effects twice while you develop, so twice is normal.
    if (all.length > 2) lines.push(`Your app asked for it ${all.length} times since the page opened. Once is usually enough.`)
    const big = Math.max(...all.map((l) => l.bytes))
    if (big > 500_000) lines.push(`Its answer is big (${kb(big)}). Asking for less at a time helps.`)
    if (lines.length) out.push({ level: slow > 3000 || all.length > 5 ? 'bad' : 'look', what: `the call to ${url}`, lines, problem: `In my app, the call to ${url} makes the page slow. ${lines.join(' ')} Find where it is called and fix it with the smallest change.` })
  }
  return out
}

export function speedCheck(doc: Document, shifts: { value: number; nodes: Element[] }[], deps: SpeedDeps): PageFinding[] {
  const win = doc.defaultView as any
  const loaded: Loaded[] = (win.performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .map((r) => ({ url: r.name, kind: r.initiatorType, ms: r.duration, bytes: r.encodedBodySize || r.transferSize || 0 }))
  const own = loaded.map((l) => ({ ...l, url: cleanUrl(l.url) })).filter((l) => !deps.ignorePrefix.some((p) => l.url.startsWith(p)) && !/[?&]_rsc=|^\/(@|node_modules|src\/)|\/_next\//.test(l.url))
  const out = judgeCalls(own)
  const place = (el: Element) => { const p = deps.inspect(el); return p ? { what: nameOf(p), loc: `${p.location.file}:${p.location.line}:${p.location.column}`, kind: p.kind, label: p.label, components: p.components } : null }
  const seen = new Set<string>()
  for (const img of doc.querySelectorAll('img')) {
    if (img.closest('whats-this-overlay') || !img.complete || !img.naturalWidth || /\.svg($|\?)|^data:/.test(img.currentSrc)) continue
    const r = img.getBoundingClientRect()
    const bytes = loaded.find((l) => l.url === img.currentSrc)?.bytes ?? 0
    const need = r.width * Math.max(win.devicePixelRatio || 1, 2)
    const base = place(img)
    if (!base || !r.width || seen.has(base.loc)) continue
    const lines: string[] = []
    if (img.naturalWidth > need * 1.5 && (bytes > 100_000 || (!bytes && img.naturalWidth > 1500))) lines.push(`The picture is ${img.naturalWidth} pixels wide but shows at ${Math.round(r.width)}${bytes ? `, and people download ${kb(bytes)} for it` : ''}. A smaller copy looks the same.`)
    else if (bytes > 700_000) lines.push(`The picture is ${kb(bytes)}. Saving it as WebP or smaller makes the page open faster.`)
    if (lines.length) { seen.add(base.loc); out.push({ ...base, level: bytes > 1_000_000 ? 'bad' : 'look', lines, problem: lines.join(' ') }) }
  }
  const jump = shifts.reduce((n, s) => n + s.value, 0)
  if (jump > 0.1) {
    const el = [...shifts].sort((a, b) => b.value - a.value).flatMap((s) => s.nodes).find((n) => n.isConnected && deps.inspect(n))
    const line = 'It jumped while the page was loading, so people can press the wrong thing. Giving pictures a width and height, or keeping room for things that arrive later, stops that.'
    out.push({ ...((el && place(el)) ?? { what: 'this page' }), level: jump > 0.25 ? 'bad' : 'look', lines: [line], problem: line })
  }
  const parts = doc.querySelectorAll('body *').length
  if (parts > 3000) out.push({ level: 'look', what: 'this page', lines: [`It draws ${parts.toLocaleString('en-US')} parts at once, which is a lot for a phone. Showing long lists a page at a time helps.`], problem: `My page draws ${parts} elements at once. Show long lists in pieces.` })
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'bad' ? -1 : 1)).slice(0, 25)
}

/** Remembers how much the page jumps while it loads. */
export function watchShifts(): { list: { value: number; nodes: Element[] }[]; stop(): void } {
  const list: { value: number; nodes: Element[] }[] = []
  try {
    const o = new PerformanceObserver((l) => { for (const e of l.getEntries() as any[]) if (!e.hadRecentInput && list.length < 100) list.push({ value: e.value, nodes: (e.sources ?? []).map((s: any) => (s.node instanceof Element ? s.node : s.node?.parentElement)).filter(Boolean) }) })
    o.observe({ type: 'layout-shift', buffered: true })
    return { list, stop: () => o.disconnect() }
  } catch { return { list, stop() {} } }
}
