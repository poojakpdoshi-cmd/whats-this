/**
 * WhatsThis browser overlay (dev only).
 * Hold Alt (Option on Mac) and move the mouse to see what each part is.
 * Alt + click to open a card that says, in plain words, what you clicked,
 * where its code lives, and which parts of the app it belongs to.
 */
import { parseLoc, shortFile, type SourceLocation } from './loc.js'
import { record, summarize } from './recorder.js'
import { mountPanel, PANEL_CSS, type Panel } from './panel.js'
import type { SentFrame } from './crashwatch.js'
import { getLang, translateTree } from './i18n.js'

export interface OverlayOptions {
  /** Absolute project root, used for "Open in editor" links. */
  root: string
  /** Attribute written by the Vite plugin. */
  attribute?: string
  /** Show the one-time "hold Alt and click" hint. Default true. */
  hint?: boolean
  /** Dev-server endpoint that traces what runs behind a click. */
  traceUrl?: string
  /** Calls whose path starts like this belong to the tools, not to your app. Default: WhatsThis's own endpoints. */
  ignorePrefix?: string | string[]
  /** How long "Do it for real" watches, in ms. Default 2500. */
  watchMs?: number
  /** Dev-server endpoints for explanations. */
  configUrl?: string
  explainUrl?: string
  /** Where clicks are remembered for coding agents. */
  clickUrl?: string
  /** Dev-server endpoint for the page tour. */
  tourUrl?: string
  /** Dev-server folder for Break check, Token saver and Undo. Without it those are off. */
  toolsUrl?: string
  /** Break check: paths that only read although they use POST. */
  checkAllow?: string[]
}

export interface ExplanationLike {
  summary: string
  dataGoesTo: string | null
  couldBreak: string[]
  by: string
  sentFiles: string[]
  files?: string[]
  note?: string
}
export interface ModelConfigLike { mode: string; sendsCode: boolean; label: string; provider: string | null }

export interface TraceStepLike { text: string; depth: number; kind?: string; server?: boolean; fn?: string; file?: string; line?: number }
export interface TraceLike { handlers: { event: string; steps: TraceStepLike[] }[]; before?: { event: string; steps: TraceStepLike[] }[]; files: string[] }

export interface ClickInfo {
  element: Element
  kind: string
  label: string
  location: SourceLocation
  components: string[]
  actions: { event: string; handler: string }[]
  /** The form around a submit button, when both come from your code. */
  form?: SourceLocation | null
  /** Next.js: your server made this part before the page reached the browser. */
  onServer?: boolean
}

// ---------- plain-words helpers (no DOM side effects, easy to test) ----------

const KINDS: Record<string, string> = {
  button: 'a button', a: 'a link', form: 'a form', img: 'a picture', video: 'a video',
  h1: 'a heading', h2: 'a heading', h3: 'a heading', h4: 'a heading', h5: 'a heading', h6: 'a heading',
  p: 'a paragraph', ul: 'a list', ol: 'a list', li: 'an item in a list', table: 'a table',
  tr: 'a row in a table', td: 'a cell in a table', th: 'a table heading', label: 'a label',
  select: 'a dropdown', option: 'a choice in a dropdown', textarea: 'a text box',
  nav: 'the navigation menu', header: 'the top part of the page', footer: 'the bottom part of the page',
  main: 'the main part of the page', section: 'a section', aside: 'a side panel', dialog: 'a pop-up',
  span: 'a piece of text', svg: 'an icon or drawing', div: 'a box that groups things',
}

const INPUT_KINDS: Record<string, string> = {
  checkbox: 'a checkbox', radio: 'a choice button', submit: 'a submit button', button: 'a button',
  password: 'a password box', email: 'an email box', number: 'a number box', search: 'a search box',
  file: 'a file picker', range: 'a slider', date: 'a date picker',
}

export function describeKind(el: Element): string {
  const tag = el.tagName.toLowerCase()
  if (tag === 'input') return INPUT_KINDS[(el as HTMLInputElement).type] ?? 'a text box'
  if (el.getAttribute('role') === 'button') return 'a button'
  return KINDS[tag] ?? `a <${tag}> element`
}

/** Short visible text of the element, for "that says ...". */
export function describeLabel(el: Element): string {
  const aria = el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? el.getAttribute('placeholder')
  const raw = aria ?? (el as HTMLElement).innerText ?? el.textContent ?? ''
  const text = raw.replace(/\s+/g, ' ').trim()
  return text.length > 60 ? text.slice(0, 57) + '...' : text
}

const EVENT_WORDS: Record<string, string> = {
  onClick: 'you click it', onSubmit: 'you submit it', onChange: 'you change it', onInput: 'you type in it',
  onKeyDown: 'you press a key', onFocus: 'you select it', onBlur: 'you leave it',
  onMouseEnter: 'your mouse moves over it', onDoubleClick: 'you double-click it',
}

// ---------- React internals (read only, dev builds) ----------

function fiberOf(el: Element): any {
  for (const key of Object.keys(el)) {
    if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) return (el as any)[key]
  }
  return null
}

function componentName(type: any): string | null {
  if (!type || typeof type === 'string') return null
  if (typeof type === 'function') return type.displayName || type.name || null
  // memo(), forwardRef(), lazy()
  return type.displayName || componentName(type.type) || componentName(type.render) || null
}

/**
 * Components from the outermost to the one that drew this element, e.g. ["App", "PayButton"].
 * Only parts of *your* code: WhatsThis tags each place you used a component, so library
 * internals (router wrappers and the like) have no tag and are left out. At most the 4 closest.
 */
export function componentChain(el: Element, attribute = 'data-wt-loc'): string[] {
  const all: string[] = []
  const yours: string[] = []
  let fiber = fiberOf(el)
  while (fiber) {
    const name = componentName(fiber.type)
    // Next.js draws your pages and layouts itself, so nothing in your code tags them. They sit right under these.
    if (name && NEXT_PAGE_FRAME.test(name) && nextApp()) {
      if (all[0] && yours[0] !== all[0] && !NEXT_INTERNAL.test(all[0])) yours.unshift(all[0])
    } else if (name && all[0] !== name && name !== NEXT_LINK) {
      all.unshift(name)
      if (fiber.memoizedProps && attribute in fiber.memoizedProps && yours[0] !== name) yours.unshift(name)
    }
    for (const info of serverComponents(fiber)) {
      if ((attribute in info.props || 'params' in info.props || 'searchParams' in info.props) && yours[0] !== info.name) yours.unshift(info.name)
    }
    fiber = fiber.return
  }
  return (yours.length || nextApp() ? yours : all).slice(-4)
}

const NEXT_LINK = 'LinkComponent'
const nextApp = () => 'next' in window
const NEXT_PAGE_FRAME = /^(ClientPageRoot|ClientSegmentRoot|App)$/
const NEXT_INTERNAL = /^(ClientPageRoot|ClientSegmentRoot|SegmentViewNode|OuterLayoutRouter|InnerLayoutRouter|PathnameContextProviderAdapter|Root|AppContainer)$/

/** Parts of the app that ran on the server. React keeps their names in dev, innermost last. */
function serverComponents(fiber: any): { name: string; props: Record<string, unknown> }[] {
  const list = Array.isArray(fiber._debugInfo) ? fiber._debugInfo : []
  return list.filter((i: any) => i && typeof i.name === 'string' && i.name !== NEXT_LINK && i.env === 'Server' && i.props).reverse()
}

/** Event handlers React attached to this element, e.g. [{ event: "you click it", handler: "pay" }]. */
export function elementActions(el: Element): { event: string; handler: string }[] {
  const props = fiberOf(el)?.memoizedProps ?? {}
  return Object.keys(props)
    // Loading a picture is not something you do, and next/image adds these to every one.
    .filter((k) => /^on[A-Z]/.test(k) && k !== 'onLoad' && k !== 'onError' && typeof props[k] === 'function')
    .map((k) => ({
      event: EVENT_WORDS[k] ?? `the "${k.slice(2).toLowerCase()}" event happens`,
      handler: props[k].name && props[k].name !== k ? props[k].name : 'an unnamed function',
    }))
}

export function inspect(target: Element, attribute = 'data-wt-loc'): ClickInfo | null {
  const element = target.closest(`[${attribute}]`)
  if (!element) return null
  const location = parseLoc(element.getAttribute(attribute) ?? '')
  if (!location) return null
  return {
    element, location,
    kind: describeKind(element),
    label: describeLabel(element),
    components: componentChain(element, attribute),
    actions: elementActions(element),
    form: formAround(element, attribute),
    onServer: fiberOf(element)?._debugOwner?.env === 'Server',
  }
}

function formAround(el: Element, attribute: string): SourceLocation | null {
  const sends = (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) && el.type === 'submit'
  return sends ? parseLoc(el.form?.getAttribute(attribute) ?? '') : null
}

export function editorLink(root: string, loc: SourceLocation): string {
  const abs = `${root.replace(/\\/g, '/').replace(/\/$/, '')}/${loc.file}`
  // Unix: vscode://file/home/me/app/src/App.tsx  Windows: vscode://file/D:/app/src/App.tsx
  return `vscode://file${abs.startsWith('/') ? '' : '/'}${abs}:${loc.line}:${loc.column}`
}

/** The card's text as plain sentences. Kept separate so it can be tested and reused by the CLI/MCP later. */
export function cardText(info: ClickInfo): { title: string; lines: string[] } {
  const title = info.label ? `This is ${info.kind} that says "${info.label}"` : `This is ${info.kind}`
  const fileName = shortFile(info.location.file)
  const lines = [`Its code is in ${fileName}, line ${info.location.line}.`]
  if (info.components.length) {
    const own = info.components[info.components.length - 1]
    lines.push(info.components.length > 1
      ? `It is drawn by the ${own} part of your app, which sits inside ${info.components.slice(0, -1).reverse().join(', inside ')}.`
      : `It is drawn by the ${own} part of your app.`)
  }
  if (info.onServer) lines.push('Your server makes this part before the page reaches your browser.')
  for (const a of info.actions) lines.push(`When ${a.event}, your app runs ${a.handler === 'an unnamed function' ? a.handler : `the function ${a.handler}`}.`)
  if (!info.actions.length && info.element.tagName.toLowerCase() !== 'button') lines.push('It only shows things. Nothing runs when you click it.')
  return { title, lines }
}

// ---------- the overlay itself ----------

const CSS = `
:host { all: initial; }
.box { position: fixed; pointer-events: none; border: 2px solid #2f6feb; background: rgba(47,111,235,.08); border-radius: 4px; z-index: 2147483646; display: none; }
.tag { position: fixed; pointer-events: none; z-index: 2147483647; font: 12px/1.3 system-ui, sans-serif; background: #1f2328; color: #fff; padding: 3px 7px; border-radius: 4px; display: none; white-space: nowrap; }
.card { position: fixed; right: 16px; bottom: 16px; width: min(400px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; z-index: 2147483647; font: 14px/1.5 system-ui, sans-serif; color: #1f2328; background: #fff; border: 1px solid #d0d7de; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.18); padding: 14px 16px; display: none; }
.card h2 { font-size: 15px; margin: 0 28px 8px 0; }
.card p { margin: 0 0 6px; }
.card .muted { color: #59636e; font-size: 12px; margin-top: 10px; }
.card a { color: #2f6feb; }
.close { position: absolute; top: 8px; right: 10px; border: 0; background: none; font-size: 18px; cursor: pointer; color: #59636e; }
.steps h3 { font-size: 13px; margin: 10px 0 4px; }
.steps ol { margin: 0 0 6px; padding-left: 20px; }
.steps li { margin: 2px 0; }
.steps li.inner { counter-increment: list-item 0; list-style: none; margin-left: -4px; color: #59636e; }
.steps li.inner::before { content: "↳ "; }
.run { margin-top: 8px; font: inherit; font-size: 13px; padding: 6px 12px; border-radius: 6px; border: 1px solid #2f6feb; background: #2f6feb; color: #fff; cursor: pointer; }
.run:disabled { opacity: .6; cursor: default; }
.live h3 { font-size: 13px; margin: 10px 0 4px; }
.plain .summary { font-weight: 600; margin: 6px 0; }
.plain h3 { font-size: 13px; margin: 10px 0 4px; }
.plain ul { margin: 0 0 6px; padding-left: 20px; }
.copy { font: inherit; font-size: 12px; padding: 2px 8px; margin: 2px 0; border-radius: 5px; border: 1px solid #d0d7de; background: #f6f8fa; color: #1f2328; cursor: pointer; }
.tour { position: fixed; right: 16px; top: 16px; width: min(380px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto; z-index: 2147483647; font: 14px/1.5 system-ui, sans-serif; color: #1f2328; background: #fff; border: 1px solid #d0d7de; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.18); padding: 14px 16px; display: none; }
.tour h2 { font-size: 15px; margin: 0 28px 8px 0; }
.tour ol { margin: 0; padding-left: 20px; }
.tour li { margin: 0 0 8px; }
.tour-item { font: inherit; font-weight: 600; background: none; border: 0; padding: 0; color: #2f6feb; cursor: pointer; text-align: left; }
.mark { position: fixed; z-index: 2147483646; pointer-events: none; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; background: #2f6feb; color: #fff; font: 600 11px/18px system-ui, sans-serif; text-align: center; box-shadow: 0 0 0 2px #fff; }
.tour-line { color: #59636e; font-size: 13px; }
.details { margin-top: 10px; padding-top: 8px; border-top: 1px solid #d0d7de; font-size: 13px; color: #59636e; }
.details p { margin: 0 0 4px; }
.footer { font-size: 13px; }
.live { margin-top: 4px; }
.hint { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 2147483647; font: 13px/1.4 system-ui, sans-serif; background: #1f2328; color: #fff; padding: 8px 14px; border-radius: 20px; }
@media (prefers-color-scheme: dark) {
  .card, .tour { background: #161b22; color: #e6edf3; border-color: #30363d; }
  .card .muted, .details, .tour-line, .steps li.inner, .close { color: #9da7b3; }
  .details { border-top-color: #30363d; }
  .card a, .tour-item { color: #6ea8fe; }
  .copy { background: #21262d; color: #e6edf3; border-color: #30363d; }
}
@media (prefers-reduced-motion: no-preference) { .card { transition: opacity .15s; } }
` + PANEL_CSS

export interface Overlay {
  host: HTMLElement
  open(info: ClickInfo): void
  close(): void
  /** Lists what every interactive part of the page does (Alt + Shift + W). */
  tour(): Promise<void>
  /** A problem your dev server reported, like a typo. Shown on the WhatsThis button. */
  problem(message: string, frames: SentFrame[]): void
  clearProblems(): void
  destroy(): void
}

export function mountOverlay(options: OverlayOptions): Overlay {
  const attribute = options.attribute ?? 'data-wt-loc'
  const host = document.createElement('whats-this-overlay')
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = `<style>${CSS}</style><div class="box"></div><div class="tag"></div>
    <div class="marks"></div><div class="tour" role="dialog" aria-label="WhatsThis page tour"><button class="close tour-close" aria-label="Close">×</button><div class="tour-body"></div></div>
    <div class="card" role="dialog" aria-label="WhatsThis"><button class="close" aria-label="Close">×</button><div class="body"></div></div>`
  document.documentElement.appendChild(host)
  const box = shadow.querySelector('.box') as HTMLElement
  const tag = shadow.querySelector('.tag') as HTMLElement
  const card = shadow.querySelector('.card') as HTMLElement
  const body = shadow.querySelector('.body') as HTMLElement
  const tourBox = shadow.querySelector('.tour') as HTMLElement
  const tourBody = shadow.querySelector('.tour-body') as HTMLElement
  const marks = shadow.querySelector('.marks') as HTMLElement
  // Numbered badges on the page itself, so each line of the tour points at its part.
  let tourItems: ClickInfo[] = []
  const placeMarks = () => {
    marks.textContent = ''
    tourItems.forEach((info, i) => {
      const r = info.element.getBoundingClientRect()
      if (r.bottom < 0 || r.top > innerHeight) return
      const m = document.createElement('div'); m.className = 'mark'; m.textContent = String(i + 1)
      m.style.left = `${Math.max(2, r.left - 9)}px`; m.style.top = `${Math.max(2, r.top - 9)}px`
      marks.appendChild(m)
    })
  }
  const hideTour = () => {
    tourBox.style.display = 'none'; marks.textContent = ''; tourItems = []
    window.removeEventListener('scroll', placeMarks, true); window.removeEventListener('resize', placeMarks)
  }

  const stopTranslating = translateTree(shadow)

  const hide = () => { box.style.display = 'none'; tag.style.display = 'none' }
  const highlight = (info: ClickInfo) => {
    const r = info.element.getBoundingClientRect()
    Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    tag.textContent = `${info.kind} · ${shortFile(info.location.file)} line ${info.location.line}`
    Object.assign(tag.style, { display: 'block', left: `${Math.max(4, r.left)}px`, top: `${Math.max(4, r.top - 24)}px` })
  }

  let openCount = 0
  let panel: Panel | null = null
  let lastFocus: HTMLElement | null = null
  let hint: HTMLElement | null = null
  const rememberClick = (info: ClickInfo, live: string[] = []) => {
    if (!options.clickUrl) return
    fetch(options.clickUrl, {
      method: 'POST',
      headers: { 'x-whats-this': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ loc: locKey(info.location), form: info.form ? locKey(info.form) : undefined, facts: { kind: info.kind, label: info.label, components: info.components }, live }),
    }).catch(() => {})
  }
  let config: Promise<ModelConfigLike | null> | null = null
  const getConfig = () => (config ??= fetch(options.configUrl!, { headers: { 'x-whats-this': '1' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null))

  const explainInto = async (target: HTMLElement, info: ClickInfo, current: () => boolean, slots?: ExplanationSlots) => {
    const cfg = await getConfig()
    if (!current()) return
    const go = async () => {
      target.textContent = cfg?.mode === 'local' ? 'Thinking on your computer... this can take up to 20 seconds.' : 'Thinking...'
      try {
        const res = await fetch(options.explainUrl!, {
          method: 'POST',
          headers: { 'x-whats-this': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ loc: locKey(info.location), form: info.form ? locKey(info.form) : undefined, facts: { kind: info.kind, label: info.label, components: info.components }, ...(getLang() === 'en' ? {} : { lang: getLang() }) }),
        })
        if (!current()) return
        renderExplanation(target, res.ok ? await res.json() : null, info, slots)
      } catch { if (current()) target.textContent = '' }
    }
    const consentKey = `whats-this:consent:${cfg?.provider ?? ''}`
    if (cfg?.sendsCode && !safeGet(consentKey)) {
      target.textContent = ''
      const ask = document.createElement('p')
      ask.textContent = `To explain this in plain words, WhatsThis can send the code behind it to ${cfg.label}. Passwords and keys it finds are hidden first.`
      const yes = document.createElement('button'); yes.className = 'run'; yes.type = 'button'
      yes.textContent = `Explain with ${cfg.label.split(' (')[0]}`
      yes.addEventListener('click', () => { safeSet(consentKey, '1'); go() })
      target.append(ask, yes)
      return
    }
    go()
  }
  const overlay: Overlay = {
    host,
    open(info) {
      const opened = ++openCount
      rememberClick(info)
      hint?.remove()
      const { title, lines } = cardText(info)
      body.textContent = ''
      const section = (cls: string) => { const d = document.createElement('div'); d.className = cls; body.appendChild(d); return d }
      // Order: what it is, what it's for, what happens, where data goes, what could break,
      // try it for real, then where the code lives. The most useful things come first.
      const h = document.createElement('h2'); h.textContent = title; body.appendChild(h)
      const summary = section('plain-summary')
      const actions = section('actions')
      for (const line of lines) {
        if (!line.startsWith('When ') && !line.startsWith('It only shows')) continue
        const p = document.createElement('p'); p.textContent = line; p.className = 'action'; actions.appendChild(p)
      }
      const steps = section('steps')
      const plain = section('plain')
      const live = canRunForReal(info) ? section('live') : null
      const whatIf = panel ? section('whatif') : null
      const change = panel ? section('change') : null
      const wrong = panel ? section('wrong') : null
      const details = section('details')
      const footer = section('footer')

      // Where the code lives: small print at the bottom.
      for (const line of lines) {
        if (line.startsWith('When ') || line.startsWith('It only shows')) continue
        const p = document.createElement('p'); p.textContent = line; details.appendChild(p)
      }
      const link = document.createElement('a')
      link.href = editorLink(options.root, info.location); link.textContent = 'Open this line in VS Code'
      const lp = document.createElement('p'); lp.appendChild(link); details.appendChild(lp)

      if (options.explainUrl && options.configUrl) {
        explainInto(plain, info, () => opened === openCount, { summary, footer })
      }
      let lastRun: string[] = []
      if (change) panel!.changeInto(change, info)
      if (wrong) panel!.wrongInto(wrong, info, () => lastRun)
      if (live) {
        const run = document.createElement('button'); run.className = 'run'; run.type = 'button'
        run.textContent = 'Do it for real and watch'
        const warn = document.createElement('p'); warn.className = 'muted'
        warn.textContent = 'This works like a normal click, so it may save data or call your server.'
        const results = document.createElement('div'); results.className = 'results'
        run.addEventListener('click', () => {
          run.disabled = true; run.textContent = 'Watching...'
          record(() => doAction(info.element), {
            attribute, windowMs: options.watchMs, ignore: host,
            ignorePrefix: options.ignorePrefix ?? options.traceUrl?.split('/').slice(0, 2).join('/'),
            describe: describeKind,
          }).then((rec) => {
            results.textContent = ''
            const h3 = document.createElement('h3'); h3.textContent = 'What really happened:'; results.appendChild(h3)
            const out = summarize(rec)
            for (const line of out) { const p = document.createElement('p'); p.textContent = line; results.appendChild(p) }
            rememberClick(info, out); lastRun = out
            run.disabled = false; run.textContent = 'Do it again'
          })
        })
        live.append(run, warn, results)
      }
      card.style.display = 'block'
      card.scrollTop = 0
      lastFocus = document.activeElement as HTMLElement | null
      card.setAttribute('tabindex', '-1'); card.focus?.({ preventScroll: true })
      if (options.traceUrl) {
        steps.textContent = 'Reading the code behind it...'
        loadTrace(options.traceUrl, info.location, info.form)
          .then((trace) => {
            if (opened !== openCount) return
            renderTrace(steps, trace, details)
            // The step list says the same thing in more detail, so drop the short version.
            if (trace?.handlers.length) actions.textContent = ''
            // Only worth asking for parts that talk to a server when you use them.
            if (whatIf && trace?.handlers.some((h) => h.steps.some((s) => s.kind === 'network' || s.server || s.kind === 'database'))) panel!.whatIfInto(whatIf, locKey(info.location))
          })
          .catch(() => { if (opened === openCount) steps.textContent = '' })
      }
    },
    close() {
      const wasOpen = card.style.display === 'block'
      card.style.display = 'none'; hideTour()
      if (wasOpen && lastFocus && document.contains(lastFocus)) lastFocus.focus?.()
    },
    async tour() {
      const items = interactiveParts(document, attribute)
      tourItems = items
      tourBody.textContent = ''
      const h = document.createElement('h2')
      h.textContent = items.length ? `This page has ${items.length} thing${items.length === 1 ? '' : 's'} you can use` : 'Nothing on this page reacts to clicks or typing'
      tourBody.appendChild(h)
      const list = document.createElement('ol'); tourBody.appendChild(list)
      const rows = new Map<string, HTMLElement>()
      const forms: Record<string, string> = {}
      for (const info of items) {
        const li = document.createElement('li')
        const name = document.createElement('button'); name.type = 'button'; name.className = 'tour-item'
        name.textContent = info.label ? `${info.kind}: "${info.label}"` : info.kind
        name.addEventListener('click', () => { hideTour(); info.element.scrollIntoView?.({ block: 'center' }); overlay.open(info) })
        name.addEventListener('mouseenter', () => highlight(info))
        name.addEventListener('mouseleave', hide)
        const what = document.createElement('div'); what.className = 'tour-line'
        what.textContent = info.actions.length ? `When ${info.actions[0].event}, your app runs ${info.actions[0].handler}.` : ''
        li.append(name, what); list.appendChild(li)
        rows.set(locKey(info.location), what)
        if (info.form) forms[locKey(info.location)] = locKey(info.form)
      }
      tourBox.style.display = 'block'
      placeMarks()
      window.addEventListener('scroll', placeMarks, true); window.addEventListener('resize', placeMarks)
      if (!options.tourUrl || !items.length) return
      try {
        const res = await fetch(options.tourUrl, {
          method: 'POST', headers: { 'x-whats-this': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ locs: [...rows.keys()], ...(Object.keys(forms).length ? { forms } : {}) }),
        })
        const { lines } = res.ok ? await res.json() : { lines: {} }
        for (const [loc, line] of Object.entries(lines as Record<string, string>)) { const row = rows.get(loc); if (row) row.textContent = line }
      } catch { /* keep the short lines */ }
    },
    problem: (message, frames) => panel?.problem(message, frames),
    clearProblems: () => panel?.clearProblems(),
    destroy() {
      stopTranslating()
      window.removeEventListener('mousemove', onMove, true)
      window.removeEventListener('click', onClick, true)
      for (const type of PRESS) window.removeEventListener(type, swallow as EventListener, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
      hideTour(); panel?.destroy()
      host.remove()
    },
  }

  const fromEvent = (e: Event) => {
    const t = e.composedPath ? (e.composedPath()[0] as Element) : (e.target as Element)
    if (!t || !(t instanceof Element) || host.contains(t) || t === host) return null
    return inspect(t, attribute)
  }
  const onMove = (e: MouseEvent) => {
    if (!e.altKey) return hide()
    const info = fromEvent(e)
    info ? highlight(info) : hide()
  }
  const onClick = (e: MouseEvent) => {
    if (!e.altKey) return
    const info = fromEvent(e)
    if (!info) return
    // Stop the app from reacting: Alt + click is for looking, not for doing.
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
    hide(); overlay.open(info)
  }
  // Some libraries act on the press, not the click (Radix menus, selects, dialogs...).
  // While Alt is held on a part of your app, WhatsThis keeps every step of the press to itself.
  const swallow = (e: MouseEvent | PointerEvent) => {
    if (!e.altKey || !fromEvent(e)) return
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
  }
  const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'auxclick'] as const
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { overlay.close(); panel?.close() }
    if (e.altKey && e.shiftKey && e.code === 'KeyB') { e.preventDefault(); panel?.toggle() }
    if (e.altKey && e.shiftKey && e.code === 'KeyW') { e.preventDefault(); overlay.tour() }
  }
  const onKeyUp = (e: KeyboardEvent) => { if (e.key === 'Alt') hide() }

  shadow.querySelector('.card .close')!.addEventListener('click', () => overlay.close())
  shadow.querySelector('.tour-close')!.addEventListener('click', () => hideTour())
  window.addEventListener('mousemove', onMove, true)
  window.addEventListener('click', onClick, true)
  for (const type of PRESS) window.addEventListener(type, swallow as EventListener, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKeyUp, true)

  if (options.toolsUrl) {
    panel = mountPanel(shadow, {
      url: options.toolsUrl, allow: options.checkAllow,
      ignorePrefix: [options.ignorePrefix ?? options.toolsUrl].flat(),
      parts: (doc) => interactiveParts(doc, attribute),
      openTour: () => void overlay.tour(), copy: copyText,
      attribute, inspect: (el) => inspect(el, attribute),
      openPart: (loc) => { const el = document.querySelector(`[${attribute}="${CSS_escape(loc)}"]`); const info = el && inspect(el, attribute); if (info) { info.element.scrollIntoView?.({ block: 'center' }); overlay.open(info) } return !!info },
      // Take the page's own copy of a part, wherever the check found it.
      show: (loc) => { const el = document.querySelector(`[${attribute}="${CSS_escape(loc)}"]`); const info = el && inspect(el, attribute); if (info) { info.element.scrollIntoView?.({ block: 'center' }); highlight(info) } else hide() },
      unshow: hide,
    })
  }

  if (options.hint !== false && !safeGet('whats-this:hinted')) {
    hint = document.createElement('div'); hint.className = 'hint'
    hint.textContent = 'WhatsThis is on: hold Alt (Option on Mac) and click anything to learn what it is. Alt + Shift + W lists everything on the page.'
    shadow.appendChild(hint)
    setTimeout(() => hint?.remove(), 6000)
    safeSet('whats-this:hinted', '1')
  }
  return overlay
}

const CSS_escape = (s: string) => s.replace(/["\\]/g, '\\$&')
const locKey = (l: SourceLocation) => `${l.file}:${l.line}:${l.column}`

/** Everything on the page that reacts to clicks or typing, once each, in page order (at most 40). */
export function interactiveParts(doc: Document, attribute = 'data-wt-loc'): ClickInfo[] {
  const seen = new Set<string>()
  const out: ClickInfo[] = []
  for (const el of doc.querySelectorAll(`[${attribute}]`)) {
    if (el.closest('[hidden], [aria-hidden="true"]') || el.closest('whats-this-overlay')) continue
    const info = inspect(el, attribute)
    if (!info || info.element !== el) continue
    const tag = el.tagName.toLowerCase()
    const usable = info.actions.length > 0 || ['button', 'a', 'form', 'input', 'select', 'textarea'].includes(tag)
    // The same line of code can draw many items (a list): show it once.
    if (!usable || seen.has(locKey(info.location))) continue
    seen.add(locKey(info.location))
    out.push(info)
    if (out.length >= 40) break
  }
  return out
}

/** Only offer "Do it for real" when the element reacts to something. */
export function canRunForReal(info: ClickInfo): boolean {
  const tag = info.element.tagName.toLowerCase()
  return info.actions.length > 0 || tag === 'button' || tag === 'a' || tag === 'form'
}

/** The real action: submit a form, focus a field, click anything else. */
export function doAction(el: Element): void {
  if (el instanceof HTMLFormElement) {
    if (typeof el.requestSubmit === 'function') el.requestSubmit()
    else el.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    el.focus()
  } else if (el instanceof HTMLElement) {
    el.click()
  }
}

/** "In plain words", "Where the data goes" and "What could break". */
export interface ExplanationSlots { summary?: HTMLElement; footer?: HTMLElement }

export function renderExplanation(target: HTMLElement, ex: ExplanationLike | null, info?: ClickInfo, slots: ExplanationSlots = {}): void {
  target.textContent = ''
  if (slots.summary) slots.summary.textContent = ''
  if (slots.footer) slots.footer.textContent = ''
  if (!ex) return
  if (ex.summary) {
    const summary = document.createElement('p'); summary.className = 'summary'; summary.textContent = ex.summary
    ;(slots.summary ?? target).appendChild(summary)
  }
  if (ex.dataGoesTo) {
    const h = document.createElement('h3'); h.textContent = 'Where the data goes:'
    const p = document.createElement('p'); p.textContent = ex.dataGoesTo
    target.append(h, p)
  }
  const files = ex.files?.length ? ex.files : info ? [info.location.file] : []
  if (ex.couldBreak.length) {
    const h = document.createElement('h3'); h.textContent = 'What could break:'
    const ul = document.createElement('ul')
    for (const r of ex.couldBreak) {
      const li = document.createElement('li'); li.textContent = r + ' '
      if (info) li.appendChild(copyButton('Copy a fix prompt', () => fixPrompt(info, files, r)))
      ul.appendChild(li)
    }
    target.append(h, ul)
  }
  const foot = slots.footer ?? target
  if (info) {
    const p = document.createElement('p')
    p.appendChild(copyButton('Copy a question for your AI', () => askPrompt(info, files)))
    foot.appendChild(p)
  }
  const by = document.createElement('p'); by.className = 'muted'
  by.textContent = `Explained by ${ex.by}.` + (ex.sentFiles.length ? ` Sent: ${ex.sentFiles.map(shortFile).join(', ')}.` : '') + (ex.note ? ` ${ex.note}` : '')
  foot.appendChild(by)
}

const whatYouClicked = (info: ClickInfo) =>
  `${info.kind}${info.label ? ` that says "${info.label}"` : ''} (${info.location.file}, line ${info.location.line})`

/** A ready-to-paste message for Cursor, Claude, Lovable, Bolt or any AI coding tool. */
export function fixPrompt(info: ClickInfo, files: string[], risk: string): string {
  return [
    `In my app, there is ${whatYouClicked(info)}.`,
    files.length > 1 ? `The code behind it is in: ${files.join(', ')}.` : '',
    `Problem: ${risk}`,
    'Please fix this with the smallest change that works, without changing anything else.',
    'Then tell me in simple words what you changed and how I can check that it works.',
  ].filter(Boolean).join('\n')
}

export function askPrompt(info: ClickInfo, files: string[]): string {
  return [
    `In my app, there is ${whatYouClicked(info)}.`,
    files.length > 1 ? `The code behind it is in: ${files.join(', ')}.` : '',
    'Please explain in simple words, for a beginner: what it does, what happens step by step when I use it, where the data goes, and what could go wrong.',
    'Do not change any code yet.',
  ].filter(Boolean).join('\n')
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older browsers, or the page has no clipboard permission.
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'; area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
    area.remove()
    return ok
  }
}

function copyButton(label: string, text: () => string): HTMLButtonElement {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'copy'; b.textContent = label
  b.addEventListener('click', async () => {
    const ok = await copyText(text())
    b.textContent = ok ? 'Copied. Paste it into your AI tool.' : "Couldn't copy. Try again."
    setTimeout(() => { b.textContent = label }, 2500)
  })
  return b
}

export async function loadTrace(url: string, loc: SourceLocation, form?: SourceLocation | null): Promise<TraceLike | null> {
  const res = await fetch(`${url}?loc=${encodeURIComponent(locKey(loc))}${form ? `&form=${encodeURIComponent(locKey(form))}` : ''}`, { headers: { 'x-whats-this': '1' } })
  return res.ok ? res.json() : null
}

/** Shows "When you click it" with numbered steps. Steps done by a called function are indented. */
export function renderTrace(target: HTMLElement, trace: TraceLike | null, filesInto?: HTMLElement): void {
  target.textContent = ''
  if (!trace || !(trace.handlers.length || trace.before?.length)) return
  if (trace.before?.length) { const p = document.createElement('p'); p.className = 'from'; p.textContent = 'Where its data comes from:'; target.appendChild(p) }
  const all = [...trace.handlers, ...(trace.before ?? [])]
  for (const h of all) {
    const title = document.createElement('h3'); title.textContent = `${h.event}:`; target.appendChild(title)
    const list = document.createElement('ol')
    for (const s of h.steps) {
      const li = document.createElement('li'); li.textContent = s.text
      if (s.depth > 0) li.className = 'inner'
      list.appendChild(li)
    }
    target.appendChild(list)
  }
  // The small print: which function runs where, for when you want to open the code.
  const where = all.flatMap((h) => h.steps).filter((s) => s.fn && s.file && s.line)
  if (where.length) {
    const p = document.createElement('p')
    p.textContent = `Code behind it: ${[...new Set(where.map((s) => `${s.fn} (${shortFile(s.file!)}, line ${s.line})`))].join(', ')}.`
    ;(filesInto ?? target).appendChild(p)
  }
}

function safeGet(k: string) { try { return localStorage.getItem(k) } catch { return null } }
function safeSet(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* private mode */ } }
