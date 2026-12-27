/**
 * Break check, the pressing half. Every button is pressed in a hidden copy of the page,
 * never on the page you are looking at, and that copy can't change anything real:
 *
 *  - anything that would save, order, delete or log out is not sent. WhatsThis answers it itself.
 *  - what the browser stores for your app (localStorage and so on) is a throwaway copy.
 *  - it can't open tabs, leave the page, send forms, download, or show message boxes.
 *
 * Each button gets a fresh copy, so one press can't affect the next.
 */
import { cleanUrl } from './recorder.js'
import { nameOf, type CheckCall, type PageSnapshot, type PartResult } from './compare.js'

export interface PartLike {
  element: Element
  kind: string
  label: string
  location: { file: string; line: number; column: number }
  form?: { file: string; line: number; column: number } | null
  components: string[]
}

export interface CheckOptions {
  /** Lists the parts of a page that react to clicks or typing. */
  parts: (doc: Document) => PartLike[]
  /** An empty page on this same address, for the hidden copy to start from. */
  blankUrl: string
  /** Calls to these paths belong to the tools and are left alone. */
  ignorePrefix?: string[]
  /** Paths that only read, even though they use POST (a search, for example). They are really sent. */
  allow?: string[]
  onProgress?: (done: number, total: number) => void
  /** Most parts to press. Default 30. */
  limit?: number
  /** Longest wait for a page or a press to settle, in ms. */
  maxWaitMs?: number
  signal?: AbortSignal
  /** Draw the hidden copy at this size instead, like a phone. */
  size?: { width: number; height: number }
  /** "What if": how the server behaves in the copy, from the start or only once a part is pressed. */
  pretend?: { how: Trouble; from: 'load' | 'press' }
  /** Open this address of your app instead of the one you are on. */
  path?: string
  /** GET addresses that change something, as patterns. Not sent when a press asks for them. */
  hold?: string[]
}

export type Trouble = 'fail' | 'slow' | 'empty' | 'loggedout'
export const SLOW_MS = 4000

/** Set inside the hidden copy, so WhatsThis doesn't start itself in there. */
export const COPY_FLAG = '__whatsthisCopy'

const RISKY_PATH = /(^|[/_.-])(delete|remove|destroy|log-?out|sign-?out|unsubscribe|cancel|reset|purge|revoke|checkout|pay|buy)([/_.-]|$)/i
const READ_PATH = /(\/Listen\/channel|:runQuery|:batchGet|\/graphql-read)$/

/** May this call really be sent from the hidden copy? Only if it reads. When in doubt: no. */
export function onlyReads(method: string, url: string, body: unknown, allow: string[] = []): boolean {
  let path: string
  try { path = new URL(url, 'http://localhost').pathname } catch { return false }
  if (allow.includes(path)) return true
  // A Next.js page being fetched is only a page, whatever it is called.
  if (method === 'GET' || method === 'HEAD') return !RISKY_PATH.test(path) || /[?&]_rsc=/.test(url)
  if (method !== 'POST') return false
  if (READ_PATH.test(path)) return true
  // GraphQL sends questions as POST too. "query ..." reads, "mutation ..." writes.
  if (typeof body === 'string' && /graphql/i.test(path)) {
    try { const q = JSON.parse(body)?.query; return typeof q === 'string' && /^\s*(query\b|\{)/.test(q) && !/\bmutation\b/.test(q) } catch { return false }
  }
  return false
}

const PRIVATE = /pass|token|secret|key|auth|mail|phone|card|cvv|ssn|address|session/i
const short = (v: unknown): string => {
  const s = v === '' ? '(nothing)' : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)
  return s.length > 40 ? s.slice(0, 37) + '...' : s
}

/** One short value per field, for "it now sends total = 0". Private-looking fields stay hidden. */
export function sentFields(body: unknown): Record<string, string> | undefined {
  let data: unknown = body
  if (typeof body === 'string') { try { data = JSON.parse(body) } catch { return body ? { text: short(body) } : undefined } }
  else if (body && typeof (body as any).entries === 'function' && !Array.isArray(body)) data = Object.fromEntries((body as any).entries())
  if (data == null) return undefined
  if (typeof data !== 'object') return { value: short(data) }
  const list = Array.isArray(data)
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(list ? { items: (data as unknown[]).length, ...((data as any[])[0] && typeof (data as any[])[0] === 'object' ? (data as any[])[0] : {}) } : (data as object)).slice(0, 20)) {
    // Empty values matter ("it now sends nothing"), so only real ones are hidden.
    out[k] = v == null || v === '' || (typeof v === 'number' && isNaN(v)) ? short(v) : PRIVATE.test(k) ? '[hidden]' : short(v)
  }
  return out
}

/** A copy of what the browser stores for your app. Writes land here and disappear with it. */
function throwawayStorage(real: Storage, onWrite: (key: string) => unknown): Storage {
  const data = new Map<string, string>()
  for (let i = 0; i < real.length; i++) { const k = real.key(i)!; data.set(k, real.getItem(k)!) }
  const api: Record<string, any> = {
    getItem: (k: string) => data.get(String(k)) ?? null,
    setItem: (k: string, v: string) => { if (data.get(String(k)) !== String(v)) onWrite(String(k)); data.set(String(k), String(v)) },
    removeItem: (k: string) => { if (data.delete(String(k))) onWrite(String(k)) },
    clear: () => { for (const k of data.keys()) onWrite(k); data.clear() },
    key: (i: number) => [...data.keys()][i] ?? null,
  }
  return new Proxy(api, {
    get: (_t, k) => (k === 'length' ? data.size : typeof k === 'string' && k in api ? api[k] : typeof k === 'string' ? data.get(k) : undefined),
    set: (_t, k, v) => { api.setItem(k as string, v); return true },
    deleteProperty: (_t, k) => { api.removeItem(k as string); return true },
    has: (_t, k) => k in api || data.has(k as string),
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: (_t, k) => (data.has(k as string) ? { value: data.get(k as string), enumerable: true, configurable: true, writable: true } : undefined),
  }) as unknown as Storage
}

export interface Log { asked: number; /** When the last server call ended. */ answered: number; pressed: boolean; calls: CheckCall[]; goes: string[]; other: string[]; errors: string[]; pending: number; left: boolean; /** Reading calls that your server answered with a problem. */ failed: { method: string; url: string; status: number }[] }

/** The same kind of answer with nothing in it: every list is empty. */
export function emptied(text: string): string {
  let data: unknown
  try { data = JSON.parse(text) } catch { return text }
  if (Array.isArray(data)) return '[]'
  if (!data || typeof data !== 'object') return 'null'
  const lists = Object.entries(data).filter(([, v]) => Array.isArray(v))
  return lists.length ? JSON.stringify({ ...data, ...Object.fromEntries(lists.map(([k]) => [k, []])) }) : '{}'
}

/** Makes the hidden copy harmless. Runs before any of your app's code does. */
function guard(win: any, log: Log, options: CheckOptions): void {
  const mine = (url: string) => (options.ignorePrefix ?? []).some((p) => cleanUrl(url).startsWith(p))
  const note = (text: string) => { if (log.pressed && !log.other.includes(text)) log.other.push(text) }
  const define = (target: any, name: string, value: unknown) => { try { Object.defineProperty(target, name, { value, configurable: true, writable: true }) } catch { /* not in this browser */ } }
  define(win, COPY_FLAG, true)

  // --- calls to a server ---
  const start = (method: string, url: string, held: boolean, body: unknown): CheckCall => {
    const call: CheckCall = { method, url: cleanUrl(url).split('?')[0], held, status: null, ...(held ? { sends: sentFields(body) } : {}) }
    // Next.js fetching the next page isn't something you wrote.
    if (log.pressed && !/[?&]_rsc=/.test(url)) log.calls.push(call)
    return call
  }
  const mayRead = (method: string, url: string, body: unknown) => {
    const full = new URL(url, win.document.baseURI)
    // Your own code says that this GET changes something. Opening the page does it anyway, a try must not.
    if (log.pressed && method === 'GET' && full.origin === location.origin && !(options.allow ?? []).includes(full.pathname) && (options.hold ?? []).some((h) => new RegExp(h).test(full.pathname))) return false
    return onlyReads(method, full.href, body, options.allow)
  }
  const failed = (method: string, url: string, status: number) => { if (status >= 400 && !log.pressed && !/[?&]_rsc=/.test(url)) log.failed.push({ method, url: cleanUrl(url).split('?')[0], status }) }
  /** What a server would most likely say: yes, and here is what you sent me. */
  const answer = (body: unknown): string => {
    let sent: any
    try { sent = typeof body === 'string' ? JSON.parse(body) : undefined } catch { /* not JSON */ }
    return JSON.stringify(Array.isArray(sent) ? sent : { ...(sent && typeof sent === 'object' ? sent : {}), id: sent?.id ?? 1, ok: true, success: true })
  }
  /** The server trouble to act out for this call, if any. Next.js fetching its own pages is left alone. */
  const trouble = (url: string): Trouble | null => {
    if (!/[?&]_rsc=/.test(url)) log.asked++
    return options.pretend && !/[?&]_rsc=/.test(url) && (options.pretend.from === 'load' || log.pressed) ? options.pretend.how : null
  }
  const TROUBLE = { fail: [500, '{"error":"Internal Server Error"}'], loggedout: [401, '{"error":"Unauthorized"}'] } as const
  const realFetch = win.fetch.bind(win)
  define(win, 'fetch', async (input: any, init?: any) => {
    const request = typeof input === 'object' && input && 'url' in input ? input : null
    const url = String(request ? request.url : input)
    if (mine(url)) return realFetch(input, init)
    const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase()
    const body = init?.body ?? (request && method !== 'GET' && method !== 'HEAD' ? await request.clone().text().catch(() => '') : undefined)
    const reads = mayRead(method, url, body)
    const call = start(method, url, !reads, body)
    const bad = trouble(url)
    log.pending++
    try {
      if (bad === 'slow') await new Promise((r) => setTimeout(r, SLOW_MS))
      if (bad === 'fail' || bad === 'loggedout') {
        await new Promise((r) => setTimeout(r, 60))
        call.status = TROUBLE[bad][0]
        return new win.Response(TROUBLE[bad][1], { status: TROUBLE[bad][0], headers: { 'content-type': 'application/json' } })
      }
      if (bad === 'empty') return new win.Response(reads ? emptied(await (await realFetch(input, init)).text()) : '{}', { status: 200, headers: { 'content-type': 'application/json' } })
      if (reads) {
        const res = await realFetch(input, init)
        call.status = res.status
        failed(method, url, res.status)
        return res
      }
      await new Promise((r) => setTimeout(r, 60))
      const headers = new win.Headers(init?.headers ?? request?.headers)
      // A Next.js server action expects its own kind of answer. This one says "done, nothing to report".
      if (headers.has('next-action')) return new win.Response(parseInt(win.next?.version ?? '16') < 15 ? '0:["$@1",["development",null]]\n1:null\n' : '0:{"a":"$@1","f":"","b":"development"}\n1:null\n', { status: 200, headers: { 'content-type': 'text/x-component' } })
      return new win.Response(answer(body), { status: 200, headers: { 'content-type': 'application/json' } })
    } finally { log.pending--; log.answered = performance.now() }
  })

  const XHR = win.XMLHttpRequest.prototype
  const { open, send } = XHR
  XHR.open = function (method: string, url: string, ...rest: any[]) { this.__wt = { method: String(method).toUpperCase(), url: String(url) }; return open.call(this, method, url, ...rest) }
  XHR.send = function (body?: any) {
    const { method, url } = this.__wt ?? { method: 'GET', url: '' }
    if (mine(url)) return send.call(this, body)
    const reads = mayRead(method, url, body)
    const call = start(method, url, !reads, body)
    log.pending++
    this.addEventListener('loadend', () => { log.pending--; log.answered = performance.now(); if (reads) { call.status = this.status || null; failed(method, url, this.status) } })
    const bad = trouble(url)
    const wrong = bad === 'fail' || bad === 'loggedout'
    if (reads && !wrong && bad !== 'empty') return bad === 'slow' ? void setTimeout(() => send.call(this, body), SLOW_MS) : send.call(this, body)
    const status = wrong ? TROUBLE[bad][0] : 200
    const reply = (text: string) => {
      for (const [k, v] of Object.entries({ readyState: 4, status, statusText: wrong ? 'Error' : 'OK', responseText: text, response: this.responseType === 'json' ? JSON.parse(text || 'null') : text, responseURL: url })) define(this, k, v)
      this.getAllResponseHeaders = () => 'content-type: application/json\r\n'
      this.getResponseHeader = (n: string) => (n.toLowerCase() === 'content-type' ? 'application/json' : null)
      for (const type of ['readystatechange', 'load', 'loadend']) this.dispatchEvent(new win.ProgressEvent(type))
    }
    if (reads && bad === 'empty') return void realFetch(url).then((r: Response) => r.text()).catch(() => '').then((t: string) => reply(emptied(t)))
    const text = wrong ? TROUBLE[bad][1] : bad === 'empty' ? '{}' : answer(body)
    setTimeout(() => reply(text), bad === 'slow' ? SLOW_MS : 60)
  }
  win.navigator.sendBeacon = (url: string, body: unknown) => { start('POST', String(url), true, body); return true }
  if (win.WebSocket) {
    const { send: wsSend } = win.WebSocket.prototype
    win.WebSocket.prototype.send = function (data: any) {
      // The dev server's own line stays open. For your app, listening is fine and talking is not.
      if (/^vite-/.test(this.protocol) || /\/_next\//.test(this.url)) return wsSend.call(this, data)
      note('it sends a live message to your server')
    }
  }

  // --- things kept in the browser ---
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try { define(win, name, throwawayStorage(window[name], (key) => /^(ally-supports-cache|__next.*|vite.*)$/.test(key) || note(`it saves "${key}" in the browser`))) } catch { /* storage is off */ }
  }
  try { Object.defineProperty(win.document, 'cookie', { configurable: true, get: () => document.cookie, set: (v: string) => note(`it saves the cookie "${String(v).split('=')[0].trim()}"`) }) } catch { /* leave it */ }
  if (win.cookieStore) for (const m of ['set', 'delete']) define(win.cookieStore, m, async () => note('it changes a cookie'))
  const blocked = () => { note('it changes data saved on this device'); throw new win.DOMException('WhatsThis holds this back during a check', 'ReadOnlyError') }
  for (const [type, methods] of [['IDBObjectStore', ['add', 'put', 'delete', 'clear']], ['IDBCursor', ['update', 'delete']], ['IDBFactory', ['deleteDatabase']], ['CacheStorage', ['delete']], ['Cache', ['put', 'add', 'addAll', 'delete']]] as const) {
    for (const m of methods) if (win[type]?.prototype?.[m]) win[type].prototype[m] = blocked
  }
  if (win.BroadcastChannel) win.BroadcastChannel.prototype.postMessage = () => {}
  if (win.ServiceWorkerContainer) win.ServiceWorkerContainer.prototype.register = () => new Promise(() => {})

  // --- things you would notice ---
  win.alert = (m: unknown) => note(`it shows a message box: "${short(m)}"`)
  win.confirm = (m: unknown) => { note(`it asks "${short(m)}"`); return true }
  win.prompt = (m: unknown) => { note(`it asks "${short(m)}"`); return 'Test' }
  win.print = () => note('it opens the print window')
  win.open = (url: unknown) => { note(`it opens ${cleanUrl(String(url ?? 'a new tab'))} in a new tab`); return null }
  if (win.navigator.clipboard) for (const m of ['write', 'writeText']) define(win.navigator.clipboard, m, async () => note('it copies something'))
  if (win.navigator.share) define(win.navigator, 'share', async () => note('it opens the share menu'))

  // --- going somewhere ---
  const went = (url: string) => {
    if (!log.pressed) return
    const u = new URL(url, location.href)
    const to = /^https?:$/.test(u.protocol) ? (u.origin === location.origin ? '' : u.origin) + u.pathname + u.hash : u.protocol + '...'
    if (!log.goes.includes(to)) log.goes.push(to)
  }
  const hist = win.History.prototype
  const { replaceState } = hist
  // Entries made in here would end up in your Back button.
  hist.pushState = function (state: any, title: string, url?: string | null) { if (url != null) went(String(url)); return replaceState.call(this, state, title, url) }
  hist.replaceState = function (state: any, title: string, url?: string | null) { return replaceState.call(this, state, title, url) }
  if (win.navigation?.addEventListener) {
    win.navigation.addEventListener('navigate', (e: any) => {
      if (e.destination.sameDocument) return
      if (e.navigationType !== 'reload') went(e.destination.url)
      if (e.cancelable) e.preventDefault()
    })
  }
  win.HTMLFormElement.prototype.submit = function () { note(`it sends the form to ${cleanUrl(this.action)}`) }
  win.addEventListener('submit', (e: any) => {
    // If your code doesn't handle the form, the browser would send it. New tabs are off in here, so aiming it at one stops that.
    e.target.setAttribute('target', '_blank')
    if (e.submitter?.hasAttribute('formtarget')) e.submitter.setAttribute('formtarget', '_blank')
    setTimeout(() => { if (!e.defaultPrevented) note(`it sends the form to ${cleanUrl(e.target.action)}`) })
  }, true)
  win.addEventListener('click', (e: any) => {
    const a = e.target?.closest?.('a[href]')
    if (!a) return
    const elsewhere = a.target && a.target !== '_self'
    setTimeout(() => { if (!e.defaultPrevented && (elsewhere || !/^https?:/.test(a.protocol))) went(a.href) })
    if (!/^https?:/.test(a.protocol)) a.setAttribute('target', '_blank')
  }, true)
  // A browser that can't cancel leaving the page: the copy is thrown away the moment it leaves.
  win.addEventListener('pagehide', () => { log.left = true })

  // --- errors ---
  const err = (m: unknown) => { const t = String(m).split('\n')[0].slice(0, 200); if (t && !log.errors.includes(t)) log.errors.push(t) }
  win.addEventListener('error', (e: any) => { if (e.message) err(e.message.replace(/^Uncaught (Error: )?/, '')) })
  win.addEventListener('unhandledrejection', (e: any) => err(e.reason?.message ?? e.reason ?? 'A promise failed'))
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** What a person could read on the page, line by line. */
export function linesOf(doc: Document): string[] {
  const text = doc.body?.innerText ?? ''
  return [...new Set(text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).map((l) => (l.length > 80 ? l.slice(0, 77) + '...' : l)))]
}

export interface Copy { /** What the server said when it was asked for this page. */ status: number; frame: HTMLIFrameElement; win: any; doc: Document; log: Log; settle(minMs: number): Promise<void>; remove(): void }

export async function openCopy(options: CheckOptions): Promise<Copy> {
  // Asked for anew each time: Next.js ties each page it hands out to one visit.
  const { html, status } = await pageHtml(options.path)
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms')
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('data-whats-this', 'copy')
  frame.tabIndex = -1
  // Drawn at full size, or text and layout would differ, but never seen and never in the way.
  frame.style.cssText = 'position:fixed;inset:0;' + (options.size ? `width:${options.size.width}px;height:${options.size.height}px;` : 'width:100vw;height:100vh;') + 'border:0;opacity:0;pointer-events:none;z-index:-2147483647'
  // Start from a real empty page: browsers don't let anyone stop "leaving" the one a frame is born with.
  frame.src = options.blankUrl
  const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }))
  document.documentElement.appendChild(frame)
  const inTime = await Promise.race([loaded.then(() => true), wait(options.maxWaitMs ?? 8000).then(() => false)])
  if (!inTime) { frame.remove(); throw new Error('The hidden copy did not open') }
  const win = frame.contentWindow as any
  const doc = win.document as Document
  const log: Log = { asked: 0, answered: 0, pressed: false, calls: [], goes: [], other: [], errors: [], pending: 0, left: false, failed: [] }
  // Writing into an empty page keeps its window, so the guard is in place before your app starts.
  // The page also gets this page's address, so your app opens on the same screen.
  doc.open()
  if (options.path) win.history.replaceState(null, '', options.path)
  guard(win, log, options)
  doc.write(html)
  doc.close()

  let lastChange = performance.now()
  const observer = new win.MutationObserver(() => { lastChange = performance.now() })
  observer.observe(doc, { subtree: true, childList: true, characterData: true, attributes: true })
  const maxWait = options.maxWaitMs ?? 8000
  return {
    status, frame, win, doc, log,
    async settle(minMs) {
      const t0 = performance.now()
      for (;;) {
        await wait(40)
        if (options.signal?.aborted || log.left) return
        const now = performance.now()
        if (now - t0 > maxWait) return
        // After a server answered, an app may still be working out where to go next.
        if (now - t0 >= minMs && log.pending === 0 && now - Math.max(lastChange, log.answered) > (log.answered ? 400 : 200)) return
      }
    },
    remove() { observer.disconnect(); frame.remove() },
  }
}

/** Waits until your app has drawn itself and stopped changing. */
export async function ready(copy: Copy, options: CheckOptions): Promise<PartLike[]> {
  const t0 = performance.now()
  const max = options.maxWaitMs ?? 8000
  await copy.settle(150)
  let parts = options.parts(copy.doc)
  // React may still be loading. A page with nothing at all on it gets the full wait.
  while (!parts.length && !copy.log.errors.length && !copy.log.left && performance.now() - t0 < max && !options.signal?.aborted) { await copy.settle(100); parts = options.parts(copy.doc) }
  // Next.js draws the page before it is wired up, so wait for React to take hold.
  while (parts.length && !parts.some((p) => Object.keys(p.element).some((k) => k.startsWith('__react'))) && performance.now() - t0 < max) await wait(50)
  return options.parts(copy.doc)
}

const SAMPLE: Record<string, string> = { email: 'test@example.com', number: '1', range: '1', password: 'Test1234!', tel: '5550100', url: 'https://example.com', date: '2026-01-15', time: '10:00', 'datetime-local': '2026-01-15T10:00', month: '2026-01', week: '2026-W03', color: '#336699' }

/** Puts these words in a box, the way React notices. */
export function setValue(win: any, el: any, value: string): void {
  Object.getOwnPropertyDescriptor((el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement : win.HTMLInputElement).prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  el.dispatchEvent(new win.Event('change', { bubbles: true }))
}

/** Types into a field the way a person would, so React notices. */
function fill(win: any, el: any): void {
  const tag = el.tagName.toLowerCase()
  const type = (el.type ?? '').toLowerCase()
  if (el.disabled || el.readOnly || ['hidden', 'submit', 'button', 'reset', 'image', 'file'].includes(type)) return
  if (type === 'checkbox' || type === 'radio') { if (!el.checked) el.click(); return }
  if (tag === 'select') {
    const other = [...el.options].find((o: any) => o.value && o.value !== el.value && !o.disabled) as any
    if (!other) return
    Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value')!.set!.call(el, other.value)
  } else {
    if (el.value && type !== 'range') return
    let value = SAMPLE[type] ?? 'Test'
    if (type === 'number' || type === 'range') value = el.min && Number(el.min) > 1 ? el.min : value
    return setValue(win, el, value)
  }
  el.dispatchEvent(new win.Event('input', { bubbles: true }))
  el.dispatchEvent(new win.Event('change', { bubbles: true }))
}

export async function use(win: any, el: any): Promise<void> {
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (['submit', 'button', 'image', 'reset'].includes(el.type)) { await fillForm(win, el.form); return el.click() }
    return fill(win, el)
  }
  if (tag === 'form') { await fillForm(win, el); return el.requestSubmit() }
  if (el.form && el.type === 'submit') await fillForm(win, el.form)
  // Menus and pop-ups from component libraries open on the press, not the click.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    const Kind = type.startsWith('pointer') && win.PointerEvent ? win.PointerEvent : win.MouseEvent
    el.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, composed: true, button: 0, pointerType: 'mouse' }))
  }
  if (typeof el.click === 'function') el.click()
  else el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }))
}

/** Filling a form's boxes first, or the browser would only say "please fill this in". */
export async function fillForm(win: any, form: any): Promise<void> {
  if (!form) return
  for (const el of [...form.elements]) { fill(win, el); await wait(0) }
  await wait(30)
}

export const at = (l: { file: string; line: number; column: number }) => `${l.file}:${l.line}:${l.column}`
const looks = (p: PartLike) => [p.location.file, p.kind, p.label, p.components.at(-1)].join('|')

export function describe(parts: PartLike[]): (PartLike & { nth: number })[] {
  const seen = new Map<string, number>()
  return parts.map((p) => { const n = seen.get(looks(p)) ?? 0; seen.set(looks(p), n + 1); return { ...p, nth: n } })
}

/** Most parts to try that only show up after another press, like the buttons in a pop-up. */
const MAX_INSIDE = 10

async function press(copy: Copy, part: PartLike & { nth: number }): Promise<PartResult> {
  const { win, doc, log } = copy
  const el = part.element as any
  const before = linesOf(doc)
  const seen: string[] = []
  const look = () => { for (const l of linesOf(doc)) if (!before.includes(l) && !seen.includes(l)) seen.push(l) }
  // Short-lived words count too: a "Saving..." that never comes back is a real change.
  const observer = new win.MutationObserver(look)
  const disabled = !!el.disabled || el.getAttribute('aria-disabled') === 'true'
  const loadErrors = [...log.errors]
  log.pressed = true
  observer.observe(doc.body, { subtree: true, childList: true, characterData: true })
  if (!disabled) {
    try { await use(win, el) } catch (e) { log.errors.push(e instanceof Error ? e.message : String(e)) }
    await copy.settle(300)
  }
  if (!log.left) look()
  observer.disconnect()
  const after = log.left ? before : linesOf(doc)
  return {
    file: part.location.file, loc: at(part.location), ...(part.form ? { form: at(part.form) } : {}),
    kind: part.kind, label: part.label, components: part.components, nth: part.nth, disabled,
    calls: log.calls, shows: seen.slice(0, 8), hides: before.filter((l) => !after.includes(l)).slice(0, 8), goes: log.goes, other: log.other,
    errors: log.errors.filter((e) => !loadErrors.includes(e)),
  }
}

const pageHtml = async (path?: string) => {
  const res = await fetch(path ?? location.href, { headers: { Accept: 'text/html' }, cache: 'no-store' })
  return { html: await res.text(), status: res.status }
}

/** Opens hidden copies of this page and presses everything on it, or only the parts asked for. */
export async function checkPage(options: CheckOptions, only?: (p: { loc: string }) => boolean): Promise<PageSnapshot> {
  const focused = document.activeElement as HTMLElement | null
  const first = await openCopy(options)
  try {
    const all = describe(await ready(first, options))
    const text = first.log.left ? [] : linesOf(first.doc)
    const errors = [...first.log.errors]
    const limit = options.limit ?? 30
    const wanted = all.map((p, i) => ({ p, i })).filter(({ p }) => !only || only({ loc: at(p.location) })).slice(0, limit)
    const results: PartResult[] = new Array(wanted.length)
    // Parts that weren't there before a press: the inside of a pop-up or a menu.
    const known = new Set(all.map((p) => at(p.location)))
    const inside: { opener: PartLike & { nth: number }; i: number; part: PartLike & { nth: number } }[] = []
    let next = 0
    let done = 0
    options.onProgress?.(0, wanted.length)
    // Three copies at a time: quick, without choking the dev server.
    await Promise.all([0, 1, 2].map(async () => {
      while (next < wanted.length && !options.signal?.aborted) {
        const n = next++
        const { p, i } = wanted[n]
        const copy = await openCopy(options)
        try {
          const now = describe(await ready(copy, options))
          const same = now.find((x) => looks(x) === looks(p) && x.nth === p.nth) ?? now[i]
          if (same) {
            results[n] = await press(copy, same)
            const stayed = !copy.log.left && !copy.log.goes.length && !copy.log.errors.length && !/^(INPUT|TEXTAREA|SELECT)$/.test(same.element.tagName)
            if (stayed) for (const q of describe(options.parts(copy.doc))) if (!known.has(at(q.location)) && !(only && !only({ loc: at(q.location) }))) { known.add(at(q.location)); inside.push({ opener: p, i, part: q }) }
          }
        } finally { copy.remove() }
        options.onProgress?.(++done, wanted.length)
      }
    }))
    const list = results.filter(Boolean)
    const more = inside.sort((a, b) => a.i - b.i).slice(0, MAX_INSIDE)
    const deep: PartResult[] = new Array(more.length)
    let turn = 0
    await Promise.all([0, 1, 2].map(async () => {
      while (turn < more.length && !options.signal?.aborted) {
        const n = turn++
        const { opener, i, part } = more[n]
        options.onProgress?.(wanted.length + n, wanted.length + more.length)
        const copy = await openCopy(options)
        try {
          const now = describe(await ready(copy, options))
          const first = now.find((x) => looks(x) === looks(opener) && x.nth === opener.nth) ?? now[i]
          if (!first) continue
          copy.log.pressed = true
          await use(copy.win, first.element); await copy.settle(300)
          const there = describe(options.parts(copy.doc)).find((x) => looks(x) === looks(part) && x.nth === part.nth)
          if (!there) continue
          // Only what the second press does counts.
          Object.assign(copy.log, { calls: [], goes: [], other: [] })
          deep[n] = { ...(await press(copy, there)), via: nameOf(opener), viaLoc: at(opener.location) }
        } finally { copy.remove() }
      }
    }))
    return { path: location.pathname, at: new Date().toISOString(), parts: [...list, ...deep.filter(Boolean)], text, errors, skipped: only ? 0 : Math.max(0, all.length - limit) }
  } finally {
    first.remove()
    if (focused && document.activeElement !== focused) focused.focus?.({ preventScroll: true })
  }
}
