/**
 * Records what really happens in the browser for a short time after you
 * press "Do it for real": server calls, which parts of the screen changed,
 * page address changes and errors. Runs only in your own browser, in dev.
 * Request and response bodies are never read, and query values are hidden.
 */
import { parseLoc, shortFile } from './loc.js'

export interface RecordedRequest {
  method: string
  url: string
  status: number | null
  ms: number
  failed: boolean
  /** Next.js calls that aren't an address you wrote: a server action, or a page being fetched. */
  what?: 'action' | 'page'
}

export interface RecordedChange {
  kind: string
  file: string
  line: number
}

export interface Recording {
  requests: RecordedRequest[]
  changes: RecordedChange[]
  navigations: string[]
  errors: string[]
  ms: number
}

export interface RecordOptions {
  attribute?: string
  /** How long to watch after the action, in ms. Default 2500. */
  windowMs?: number
  /** Longest wait for slow server calls, in ms. Default 10000. */
  maxMs?: number
  /** Element to leave out of screen changes (the overlay itself). */
  ignore?: Element
  /** Calls to these paths belong to WhatsThis or the dev server and are left out. */
  ignorePrefix?: string | string[]
  describe?: (el: Element) => string
}

/** "/api/orders?id=5&token=abc" -> "/api/orders?id=…&token=…" (same-site URLs lose their origin). */
export function cleanUrl(raw: string): string {
  let u: URL
  try { u = new URL(raw, location.href) } catch { return String(raw).split('?')[0] }
  const keys = [...u.searchParams.keys()]
  const query = keys.length ? '?' + keys.map((k) => `${k}=…`).join('&') : ''
  const where = u.origin === location.origin ? '' : u.origin
  return `${where}${u.pathname}${query}`
}

function hasHeader(headers: HeadersInit | undefined, name: string): boolean {
  try { return new Headers(headers).has(name) } catch { return false }
}

export function record(action: () => void, options: RecordOptions = {}): Promise<Recording> {
  const attribute = options.attribute ?? 'data-wt-loc'
  const windowMs = options.windowMs ?? 2500
  const maxMs = options.maxMs ?? 10000
  const skip = (url: string) => [options.ignorePrefix ?? []].flat().some((p) => cleanUrl(url).startsWith(p))
  const rec: Recording = { requests: [], changes: [], navigations: [], errors: [], ms: 0 }
  const started = performance.now()
  let pending = 0

  // --- server calls: fetch ---
  const realFetch = window.fetch
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    if (skip(url)) return realFetch.call(window, input as any, init)
    const t0 = performance.now()
    const entry: RecordedRequest = { method, url: cleanUrl(url), status: null, ms: 0, failed: false }
    if (hasHeader(init?.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined), 'next-action')) entry.what = 'action'
    else if (/[?&]_rsc=/.test(url)) { entry.what = 'page'; entry.url = entry.url.split('?')[0] }
    // Next.js may fetch the same page twice in dev. Once is enough to read about.
    if (!(entry.what === 'page' && rec.requests.some((r) => r.what === 'page' && r.url === entry.url))) rec.requests.push(entry)
    pending++
    return realFetch.call(window, input as any, init).then(
      (res) => { entry.status = res.status; entry.failed = !res.ok; entry.ms = Math.round(performance.now() - t0); pending--; return res },
      (err) => { entry.failed = true; entry.ms = Math.round(performance.now() - t0); pending--; throw err },
    )
  } as typeof fetch

  // --- server calls: XMLHttpRequest (axios uses this) ---
  const XHR = window.XMLHttpRequest?.prototype
  const realOpen = XHR?.open
  const realSend = XHR?.send
  if (XHR && realOpen && realSend) {
    XHR.open = function (this: any, method: string, url: string | URL, ...rest: any[]) {
      this.__wt = { method: String(method).toUpperCase(), url: String(url) }
      return (realOpen as any).call(this, method, url, ...rest)
    }
    XHR.send = function (this: any, body?: any) {
      const info = this.__wt
      if (info && !skip(info.url)) {
        const t0 = performance.now()
        const entry: RecordedRequest = { method: info.method, url: cleanUrl(info.url), status: null, ms: 0, failed: false }
        rec.requests.push(entry)
        pending++
        this.addEventListener('loadend', () => {
          entry.status = this.status || null
          entry.failed = !this.status || this.status >= 400
          entry.ms = Math.round(performance.now() - t0)
          pending--
        })
      }
      return realSend.call(this, body)
    }
  }

  // --- screen changes ---
  const seen = new Set<Element>()
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      const node = m.target instanceof Element ? m.target : m.target.parentElement
      if (!node || (options.ignore && options.ignore.contains(node))) continue
      const owner = node.closest(`[${attribute}]`)
      // Something added to the page itself, like a pop-up's container, says nothing about where to look.
      if (!owner || owner === document.body || owner === document.documentElement || seen.has(owner)) continue
      seen.add(owner)
      const loc = parseLoc(owner.getAttribute(attribute) ?? '')
      if (loc) rec.changes.push({ kind: options.describe ? options.describe(owner) : owner.tagName.toLowerCase(), file: loc.file, line: loc.line })
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'disabled', 'hidden', 'value', 'src', 'aria-busy'] })

  // --- page address and errors ---
  const startHref = location.href
  const realPush = history.pushState
  const realReplace = history.replaceState
  const noteNav = () => { const p = location.pathname + location.hash; if (rec.navigations.at(-1) !== p) rec.navigations.push(p) }
  history.pushState = function (...args: any[]) { const r = (realPush as any).apply(this, args); noteNav(); return r }
  history.replaceState = function (...args: any[]) { const r = (realReplace as any).apply(this, args); if (location.href !== startHref) noteNav(); return r }
  const onPop = () => noteNav()
  const onError = (e: ErrorEvent) => rec.errors.push(e.message || 'An error happened')
  const onRejection = (e: PromiseRejectionEvent) => rec.errors.push(String((e.reason && e.reason.message) || e.reason || 'A promise failed'))
  const realConsoleError = console.error
  console.error = function (...args: any[]) {
    rec.errors.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ').slice(0, 200))
    return realConsoleError.apply(this, args)
  }
  window.addEventListener('popstate', onPop)
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)

  const restore = () => {
    window.fetch = realFetch
    if (XHR && realOpen && realSend) { XHR.open = realOpen; XHR.send = realSend }
    observer.disconnect()
    history.pushState = realPush
    history.replaceState = realReplace
    console.error = realConsoleError
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }

  try { action() } catch (err) { rec.errors.push(err instanceof Error ? err.message : String(err)) }

  return new Promise((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - started
      if ((elapsed >= windowMs && pending === 0) || elapsed >= maxMs) {
        // Let the last screen updates land before stopping.
        setTimeout(() => { restore(); rec.ms = Math.round(performance.now() - started); resolve(rec) }, 50)
      } else setTimeout(tick, 100)
    }
    setTimeout(tick, Math.min(100, windowMs))
  })
}

const STATUS_WORDS: Record<number, string> = {
  200: 'answered OK', 201: 'said it was saved', 204: 'said it was done', 301: 'pointed somewhere else', 302: 'pointed somewhere else', 303: 'did it and sent you to another page', 307: 'pointed somewhere else', 308: 'pointed somewhere else',
  400: 'said the request was wrong', 401: 'said you need to log in', 403: 'said you are not allowed', 404: "said it couldn't find that",
  409: 'said it clashes with something already there', 422: "said some details weren't right", 429: 'said too many requests, slow down',
  500: 'had an error on its side', 502: "couldn't reach the next server", 503: 'is down or busy',
}

function statusWords(r: RecordedRequest): string {
  if (r.status == null) return "didn't answer (the server may be off, or the address is wrong)"
  return STATUS_WORDS[r.status] ?? (r.status < 400 ? 'answered' : 'answered with a problem')
}

/** Plain sentences for the card. */
export function summarize(rec: Recording): string[] {
  const lines: string[] = []
  const n = rec.requests.length
  if (n) {
    lines.push(n === 1 ? 'Your app talked to a server once:' : `Your app talked to a server ${n} times:`)
    for (const r of rec.requests) lines.push(`• ${r.what === 'action' ? 'A function on your server (a "server action")' : r.what === 'page' ? `The page ${r.url}` : `${r.method} ${r.url}`}: the server ${statusWords(r)}${r.status ? ` (${r.status})` : ''}, in ${r.ms} ms.`)
  }
  if (rec.changes.length) {
    const places = rec.changes.slice(0, 4).map((c) => `${c.kind} (${shortFile(c.file)}, line ${c.line})`)
    const more = rec.changes.length > 4 ? ` and ${rec.changes.length - 4} more` : ''
    lines.push(`The screen changed in ${rec.changes.length === 1 ? 'one place' : `${rec.changes.length} places`}: ${places.join(', ')}${more}.`)
  }
  for (const p of rec.navigations) lines.push(`The page address changed to ${p}.`)
  for (const e of rec.errors.slice(0, 3)) lines.push(`Something went wrong: ${e}`)
  if (!lines.length) lines.push(`Nothing visible happened in ${Math.round(rec.ms / 100) / 10} seconds.`)
  return lines
}
