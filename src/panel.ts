/**
 * The small WhatsThis button in the corner: remember how the app works, check what an edit
 * broke, take the edit back. Also the "Something's wrong with this" box on the card.
 */
import { checkPage, type CheckOptions, type PartLike } from './check.js'
import { makeTools, TOOLS_CSS } from './tools.js'
import { watchCrashes, type SentFrame } from './crashwatch.js'
import { did } from './start.js'
import { getLang, LANGS, setLang } from './i18n.js'
import { comparePages, steady, headline, placeOf, nameOf, type Finding, type PageSnapshot } from './compare.js'

export interface PanelDeps {
  url: string
  allow?: string[]
  ignorePrefix: string[]
  parts: (doc: Document) => PartLike[]
  openTour: () => void
  copy: (text: string) => Promise<boolean>
  show: (loc: string) => void
  unshow: () => void
  inspect: (el: Element) => PartLike | null
  attribute: string
  /** Opens the card of a part that is on this page. */
  openPart: (loc: string) => boolean
}

export interface Panel {
  toggle(): void
  close(): void
  /** Adds "Something's wrong with this" to the card of one part. */
  wrongInto(target: HTMLElement, info: PartLike, live: () => string[]): void
  /** Adds "What if the server fails?" and "Change the words or the look" to the card of one part. */
  whatIfInto(target: HTMLElement, loc: string): void
  changeInto(target: HTMLElement, info: PartLike): void
  /** A problem the dev server told us about, like a typo that stops your code from loading. */
  problem(message: string, frames: SentFrame[]): void
  clearProblems(): void
  destroy(): void
}

interface EditLike { id: number; at: number; rev: string; files: { file: string; change: string }[] }
interface Status { undo: boolean; remembered: { at: string; parts: number } | null; edits: EditLike[]; canRedo: EditLike | null }

export const PANEL_CSS = `
.launch { position: fixed; left: 14px; bottom: 64px; z-index: 2147483645; font: 600 12px/1 system-ui, sans-serif; color: #fff; background: #1f2328; border: 1px solid #59636e; border-radius: 16px; padding: 9px 12px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.25); max-width: calc(100vw - 28px); }
.launch.alert { background: #9a6700; border-color: #d4a72c; }
.launch:focus-visible, .panel button:focus-visible, .wrong button:focus-visible { outline: 2px solid #2f6feb; outline-offset: 2px; }
.panel { position: fixed; left: 14px; bottom: 104px; width: min(400px, calc(100vw - 28px)); max-height: calc(100vh - 124px); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box; z-index: 2147483647; font: 14px/1.5 system-ui, sans-serif; color: #1f2328; background: #fff; border: 1px solid #d0d7de; border-radius: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.18); padding: 14px 16px; display: none; }
.panel h2 { font-size: 15px; margin: 0 28px 6px 0; }
.panel p { margin: 0 0 8px; }
.panel .muted, .wrong .muted { color: #59636e; font-size: 12px; }
.panel .run { margin: 0 8px 8px 0; }
.panel .plainbtn, .wrong .plainbtn { font: inherit; font-size: 13px; padding: 6px 12px; border-radius: 6px; border: 1px solid #d0d7de; background: #f6f8fa; color: #1f2328; cursor: pointer; margin: 0 8px 8px 0; }
.panel button:disabled, .wrong button:disabled { opacity: .6; cursor: default; }
.found { list-style: none; margin: 8px 0; padding: 0; }
.found li { border-left: 3px solid #d0d7de; padding: 2px 0 2px 10px; margin: 0 0 12px; }
.found li.broke { border-color: #cf222e; }
.found li.changed { border-color: #bf8700; }
.found b { display: block; }
.found .state { font-size: 12px; font-weight: 600; }
.found .broke .state { color: #cf222e; }
.found .changed .state { color: #9a6700; }
.found .line { display: block; }
.wrong { margin-top: 10px; }
.wrong textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid #d0d7de; border-radius: 6px; margin: 4px 0; background: #fff; color: #1f2328; resize: vertical; }
.wrong label { font-size: 13px; font-weight: 600; }
@media (prefers-color-scheme: dark) {
  .panel { background: #161b22; color: #e6edf3; border-color: #30363d; }
  .panel .muted, .wrong .muted { color: #9da7b3; }
  .panel .plainbtn, .wrong .plainbtn { background: #21262d; color: #e6edf3; border-color: #30363d; }
  .wrong textarea { background: #0d1117; color: #e6edf3; border-color: #30363d; }
  .found .broke .state { color: #ff7b72; } .found .changed .state { color: #e3b341; }
}
` + TOOLS_CSS

const STATE = { broke: 'Stopped working', changed: 'Changed', new: 'New' }

export const ago = (from: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - from) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}

const filesOf = (e: EditLike) => {
  const names = e.files.map((f) => f.file.split('/').pop()!)
  return names.slice(0, 2).join(', ') + (names.length > 2 ? ` and ${names.length - 2} more` : '')
}

/** "About 310 tokens instead of 2,900". Says so plainly when there's nothing to save. */
export function savingText(c: { tokens: number; wholeTokens: number; files: string[] }): string {
  const n = (x: number) => x.toLocaleString('en-US')
  if (!c.files.length || c.tokens >= c.wholeTokens) return `About ${n(c.tokens)} tokens. These files are so small that sending them whole costs about the same.`
  return `About ${n(c.tokens)} tokens, instead of about ${n(c.wholeTokens)} if your AI reads the ${c.files.length === 1 ? 'whole file' : `${c.files.length} files`} behind it. That's ${Math.round((1 - c.tokens / c.wholeTokens) * 100)}% less. (Estimate: 4 characters are about 1 token.)`
}

/** What one press did, in plain lines, for an AI that can't see the screen. */
export function pressLines(p: PageSnapshot['parts'][number]): string[] {
  if (p.disabled) return ["It is turned off, so it can't be pressed."]
  const out = [
    ...p.errors.map((e) => `Error: ${e}`),
    ...p.calls.map((c) => c.held ? `It tries to send ${c.method} ${c.url}${c.sends ? ` with ${Object.entries(c.sends).map(([k, v]) => `${k} = ${v}`).join(', ')}` : ''} (held back by WhatsThis, not sent)` : `${c.method} ${c.url} answered ${c.status ?? 'nothing'}`),
    ...(p.shows.length ? [`The screen shows: ${p.shows.map((s) => `"${s}"`).join(', ')}`] : []),
    ...(p.hides.length ? [`Gone from the screen: ${p.hides.map((s) => `"${s}"`).join(', ')}`] : []),
    ...p.goes.map((g) => `It opens ${g}`), ...p.other,
  ]
  return out.length ? out : ['Nothing visible happens.']
}

export function mountPanel(shadow: ShadowRoot, deps: PanelDeps): Panel {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n }
  const button = (text: string, cls: string, run: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', run); return b }
  const launch = button('WhatsThis', 'launch', () => api.toggle())
  const box = el('div', 'panel'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'WhatsThis tools')
  const x = button('×', 'close', () => api.close()); x.setAttribute('aria-label', 'Close')
  const body = el('div'); body.setAttribute('aria-live', 'polite')
  box.append(x, body)
  shadow.append(launch, box)

  const headers = { 'x-whats-this': '1', 'Content-Type': 'application/json' }
  const path = () => encodeURIComponent(location.pathname)
  const get = async (name: string) => { const r = await fetch(`${deps.url}/${name}?path=${path()}`, { headers: { 'x-whats-this': '1' } }); if (!r.ok) throw new Error(name); return r.json() }
  const send = async (name: string, data: unknown) => { const r = await fetch(`${deps.url}/${name}`, { method: 'POST', headers, body: JSON.stringify(data) }); if (!r.ok) throw new Error(name); return r.status === 204 ? null : r.json() }

  let status: Status | null = null
  let busy = false
  let stopNow: AbortController | null = null
  /** The edit the last check looked at, so the button only calls for attention about newer ones. */
  let checkedRev = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  /** The first screen follows your edits. Results stay put while you read them. */
  let atHome = true
  const open = () => box.style.display === 'block'

  let started = false
  const crashes = watchCrashes(() => { if (started && !busy) label() })
  started = true
  const label = () => {
    if (crashes.list.some((p) => p.crash)) { launch.className = 'launch crash'; launch.textContent = 'Something went wrong. See why?'; return }
    const news = !!status?.remembered && status.edits.length > 0 && status.edits[0].rev !== checkedRev
    launch.className = news ? 'launch alert' : 'launch'
    launch.textContent = news ? 'Code changed. See what broke?' : 'WhatsThis'
  }
  const refresh = async () => { try { status = await get('status') } catch { /* the dev server is restarting */ } if (!busy) label() }
  const loop = () => {
    clearTimeout(timer)
    // Only pages you asked it to remember are worth watching.
    timer = setTimeout(async () => { 
      if (status?.remembered && !document.hidden && !busy) {
        const was = status.edits[0]?.rev
        await refresh()
        if (open() && atHome && !busy && status?.edits[0]?.rev !== was) home()
      }
      loop()
     }, 3000)
  }

  // GET addresses that change something, read from your server code.
  let hold: string[] = []
  const learn = () => get('pages').then((p) => { hold = p.hold }).catch(() => {})
  const options = (onProgress?: CheckOptions['onProgress']): CheckOptions => ({ parts: deps.parts, hold, blankUrl: `${deps.url}/blank`, ignorePrefix: deps.ignorePrefix, allow: deps.allow, onProgress, signal: (stopNow = new AbortController()).signal })

  const working = (title: string) => {
    busy = true
    body.textContent = ''
    const line = el('p', 'muted', 'Opening a hidden copy of your page...')
    body.append(el('h2', '', title), line, el('p', 'muted', 'Nothing is saved, ordered or deleted while it does this.'), button('Stop', 'plainbtn', () => stopNow?.abort()))
    return (done: number, total: number) => { line.textContent = total ? `Trying ${Math.min(done + 1, total)} of ${total}...` : 'Nothing to press on this page.' }
  }
  const failed = (text: string) => { busy = false; later(null); home(text) }

  const remember = async () => {
    const progress = working('Remembering how it works now')
    try {
      await learn()
      const snapshot = await checkPage(options(progress))
      if (stopNow?.signal.aborted) return failed('Stopped. Nothing was remembered.')
      if (!snapshot.parts.length && !snapshot.text.length) return failed("The page looks empty, so there's nothing to remember yet.")
      await send('baseline', { snapshot })
      busy = false; checkedRev = ''; did('remember')
      await refresh(); home('Remembered. Now ask your AI for the change you want.', snapshot.skipped)
    } catch { failed("That didn't work. Is your app still running?") }
  }

  const NOTE = 'whats-this:carry-on'
  const later = (text: string | null) => { try { text === null ? sessionStorage.removeItem(NOTE) : sessionStorage.setItem(NOTE, JSON.stringify({ text, at: Date.now() })) } catch { /* private mode */ } }

  const check = async (after = '', lastTry = false): Promise<void> => {
    const progress = working(after || 'Trying every button again')
    try {
      const { snapshot: before } = await get('baseline') as { snapshot: PageSnapshot | null }
      if (!before) return failed('There is nothing remembered for this page yet.')
      await learn()
      const rev = (await get('status') as Status).edits[0]?.rev ?? ''
      const now = await checkPage(options(progress))
      let findings = comparePages(before, now)
      // Look twice at anything that differs. A clock or a random number is not a break.
      const again = new Set(findings.map((f) => f.loc).filter(Boolean))
      if (findings.length && !stopNow?.signal.aborted) {
        // To look inside a pop-up again, it has to be opened again.
        for (const p of now.parts) if (p.viaLoc && again.has(p.loc)) again.add(p.viaLoc)
        const second = await checkPage(options(progress), (p) => again.has(p.loc))
        const redone = now.parts.map((p) => second.parts.find((s) => s.loc === p.loc && s.nth === p.nth) ?? p)
        findings = steady(findings, comparePages(before, { ...now, parts: redone, text: second.text, errors: second.errors }))
      }
      if (after && !lastTry && findings.length && !stopNow?.signal.aborted) {
        // The dev server may not have noticed the files yet. Look once more before saying so.
        await new Promise((f) => setTimeout(f, 1500))
        return check(after, true)
      }
      later(null)
      if (stopNow?.signal.aborted) return failed('Stopped before it was done.')
      busy = false; checkedRev = rev
      await send('report', { path: location.pathname, findings })
      await refresh(); results(findings, before.parts.length, now.skipped)
    } catch { failed("That didn't work. Is your app still running?") }
  }

  const move = async (data: object, done: string) => {
    let r: { ok: boolean; reason?: string }
    // Some edits make the dev server reload the page, maybe before it has even answered.
    // So leave a note first, to carry on afterwards.
    later(done)
    try { r = await send('undo', data) } catch { return failed("That didn't work. Is your app still running?") }
    await refresh()
    if (!r.ok) return failed(r.reason!)
    if (!status?.remembered) return failed(done)
    // Give the dev server a moment to pick the files up, then prove it.
    const progress = working(done); progress(0, 0)
    await new Promise((f) => setTimeout(f, 700))
    await check(done)
  }

  const undoRow = (first = false): HTMLElement[] => {
    const out: HTMLElement[] = []
    const last = status?.edits[0]
    if (status?.undo && last) {
      out.push(button('Undo the last edit', first ? 'run' : 'plainbtn', () => void move({ rev: last.rev }, 'Took the last edit back')))
      out.push(button('What changed?', 'plainbtn', () => void tools.changes()))
      out.push(el('p', 'muted', `Last edit: ${filesOf(last)}, ${ago(last.at)}.${status.edits.length > 1 ? ` ${status.edits.length} edits since it was remembered.` : ''}`))
    } else if (status?.canRedo) {
      const back = status.canRedo
      out.push(button('Put the edit back', 'plainbtn', () => void move({ redo: true }, 'Put the edit back')), el('p', 'muted', `You took back: ${filesOf(back)}.`))
    }
    return out
  }

  const home = (note = '', skipped = 0) => {
    atHome = true; label()
    body.textContent = ''
    const r = status?.remembered
    const changed = !!r && !!status?.edits.length
    body.append(el('h2', '', changed ? 'Your code changed' : r ? 'Ready for your next change' : 'Before you ask your AI for a change'))
    if (note) body.append(el('p', '', note))
    const first = tools.firstSteps()
    if (first && !note && !changed) body.append(first)
    if (changed) {
      body.append(button('See what broke', 'run', () => void check()), ...undoRow())
    } else {
      if (r) body.append(el('p', 'muted', `WhatsThis knows how ${r.parts} thing${r.parts === 1 ? '' : 's'} on this page worked, ${ago(Date.parse(r.at))}.`))
      else body.append(el('p', '', 'Let WhatsThis try every button first. After the change, it tells you what stopped working.'))
      body.append(button(r ? 'Remember it again' : 'Remember how it works now', r ? 'plainbtn' : 'run', () => void remember()))
      if (r) body.append(button('Check anyway', 'plainbtn', () => void check()))
      body.append(...undoRow())
    }
    if (skipped) body.append(el('p', 'muted', `This page has ${skipped} more part${skipped === 1 ? '' : 's'} than it tries at once. Those are not checked.`))
    body.append(el('p', 'muted', 'It uses a hidden copy of the page, and what that copy would save, order or delete is never sent.'))
    body.append(tools.menu(() => { api.close(); deps.openTour() }, languages()))
  }

  const results = (findings: Finding[], checked: number, skipped: number) => {
    atHome = false; label()
    body.textContent = ''
    body.append(el('h2', '', headline(findings, checked)))
    const list = el('ul', 'found')
    for (const f of findings.filter((x) => x.level !== 'new')) {
      const li = el('li', f.level)
      li.append(el('span', 'state', STATE[f.level]), el('b', '', f.what[0].toUpperCase() + f.what.slice(1)))
      for (const l of f.lines.slice(0, 4)) li.append(el('span', 'line', l))
      if (f.loc) {
        li.append(el('span', 'muted', placeOf(f.loc)), el('br'))
        li.addEventListener('mouseenter', () => deps.show(f.loc!)); li.addEventListener('mouseleave', () => deps.unshow())
      }
      li.append(...copyFix(() => ({ loc: f.loc, form: f.form, facts: { kind: f.kind ?? 'a part of the page', label: f.label ?? '', components: f.components ?? [] }, problem: `After the last edit, ${f.what} works differently. ${f.lines.join(' ')}`, withEdit: true })))
      list.append(li)
    }
    if (list.children.length) body.append(list)
    const fresh = findings.filter((f) => f.level === 'new')
    if (fresh.length) body.append(el('p', 'muted', `New: ${fresh.slice(0, 4).map((f) => (f.what === 'this page' ? f.lines[0] : f.what)).join('; ')}`))
    if (status?.edits.length || status?.canRedo) body.append(...undoRow(findings.some((f) => f.level === 'broke')))
    body.append(button(findings.length ? 'This is what I wanted' : 'Remember this version', 'plainbtn', () => void remember()), button('Check again', 'plainbtn', () => void check()))
    if (skipped) body.append(el('p', 'muted', `${skipped} more part${skipped === 1 ? '' : 's'} on this page were not tried.`))
    body.append(el('p', 'muted', "Not tried: your server's own saving, since nothing was really sent, and anything that takes more than two presses to get to."))
  }

  /** A copy button that says how much smaller the message is. */
  const copyFix = (ask: () => object | Promise<object>, text = 'Copy a small fix prompt'): HTMLElement[] => {
    const says = el('span', 'muted')
    const b = button(text, 'copy', async () => {
      b.disabled = true
      try {
        const c = await send('context', { path: location.pathname, remember: true, ...(await ask()) })
        const ok = await deps.copy(c.text)
        b.textContent = ok ? 'Copied. Paste it into your AI tool.' : "Couldn't copy. Try again."
        says.textContent = ' ' + savingText(c)
      } catch { b.textContent = "That didn't work. Try again." }
      b.disabled = false
      setTimeout(() => { b.textContent = text }, 2500)
    })
    return [b, says]
  }

  const languages = () => {
    const l = el('label', 'muted', 'Language: ')
    l.style.cssText = 'display:block;margin-top:10px'
    const s = el('select', 'lang')
    for (const [code, name] of LANGS) { const o = el('option', '', name); o.value = code; o.selected = code === getLang(); s.append(o) }
    s.addEventListener('change', () => { setLang(s.value); home() })
    l.append(s)
    return l
  }
  const screen = (title: string) => {
    busy = false; atHome = false; label()
    body.textContent = ''
    const back = button('Back', 'back', () => { deps.unshow(); home() })
    body.append(back, el('h2', '', title))
    box.scrollTop = 0
    return body
  }
  const tools = makeTools({
    el, button, get, send, copy: deps.copy, copyFix: (ask, text) => copyFix(ask, text), show: deps.show, unshow: deps.unshow, inspect: deps.inspect, attribute: deps.attribute,
    openPart: (loc) => { const ok = deps.openPart(loc); if (ok) api.close(); return ok },
    options: () => ({ ...options(), signal: stopNow!.signal }), screen, root: () => shadow,
    busy: (title, line) => {
      busy = true; atHome = false; body.textContent = ''
      stopNow = new AbortController()
      const p = el('p', 'muted', line)
      body.append(el('h2', '', title), p, button('Stop', 'plainbtn', () => { stopNow?.abort(); busy = false; home('Stopped.') }))
      return (t) => { p.textContent = t }
    },
    stopped: () => { const s = !!stopNow?.signal.aborted; if (!s) busy = false; return s },
    problems: () => crashes, ignorePrefix: deps.ignorePrefix,
    move: (data, done) => move(data, done),
  })

  const api: Panel = {
    whatIfInto: (target, loc) => tools.whatIfInto(target, loc),
    changeInto: (target, info) => { const [a, b] = [el('div'), el('div')]; target.append(a, b); tools.changeInto(a, info); tools.wishInto(b, info) },
    problem: (message, frames) => crashes.add(message, '', true, frames),
    clearProblems: () => { if (crashes.list.length) crashes.clear() },
    toggle() {
      if (open()) return api.close()
      box.style.display = 'block'; void learn()
      if (!busy && atHome && crashes.list.some((p) => p.crash)) return void tools.crash()
      if (!busy && atHome) { home(); void refresh().then(() => { if (!busy && open() && atHome) home() }) }
    },
    close() { box.style.display = 'none'; atHome = true; deps.unshow() },
    wrongInto(target, info, live) {
      did('click') // a card is open, so they found the way in
      const start = button("Something's wrong with this", 'plainbtn', () => {
        target.textContent = ''
        const words = el('textarea'); words.rows = 2; words.id = 'wt-wrong'; words.placeholder = 'For example: it says paid but no order shows up'
        const l = el('label', '', "What's wrong? (you can leave this empty)"); l.htmlFor = 'wt-wrong'
        target.append(l, words, ...copyFix(async () => {
          let lines = live()
          // Not tried for real yet: press it in a hidden copy, so your AI knows what happens.
          if (!lines.length) {
            await learn()
            const key = `${info.location.file}:${info.location.line}:${info.location.column}`
            const page = await checkPage(options(), (p) => p.loc === key).catch(() => null)
            lines = page?.parts[0] ? pressLines(page.parts[0]) : []
          }
          const key = (x: PartLike['location']) => `${x.file}:${x.line}:${x.column}`
          return { loc: key(info.location), form: info.form ? key(info.form) : undefined, facts: { kind: info.kind, label: info.label, components: info.components }, live: lines, problem: words.value.trim() || `Something is wrong with ${nameOf(info)}.` }
        }, 'Copy a message for your AI'))
        // Your app's own keyboard shortcuts shouldn't react to this.
        words.addEventListener('keydown', (e) => e.stopPropagation())
        words.focus()
      })
      target.append(start)
    },
    destroy() { crashes.stop(); tools.destroy(); clearTimeout(timer); stopNow?.abort(); launch.remove(); box.remove() },
  }
  label()
  let carryOn: { text: string; at: number } | null = null
  try { carryOn = JSON.parse(sessionStorage.getItem(NOTE) ?? 'null') } catch { /* nothing to carry on with */ }
  void refresh().then(() => {
    loop()
    if (carryOn && Date.now() - carryOn.at < 30_000) { box.style.display = 'block'; void check(carryOn.text) }
  })
  return api
}
