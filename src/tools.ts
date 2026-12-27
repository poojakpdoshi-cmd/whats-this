/** The screens behind "More tools" in the WhatsThis panel, and the two extra buttons on a card. */
import { openCopy, ready, type CheckOptions, type PartLike } from './check.js'
import { nameOf, placeOf } from './compare.js'
import { accessCheck } from './access.js'
import { phoneCheck, PHONE } from './phone.js'
import { whatIfPage, whatIfPart } from './whatif.js'
import { yourFrames, type Problem } from './crashwatch.js'
import { speedCheck, watchShifts } from './speed.js'
import { shareCard } from './share.js'
import { WORDS } from './words.js'
import { getLang } from './i18n.js'
import { makeMore, MORE_CSS } from './more.js'
import type { PageFinding } from './findings.js'

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => HTMLElementTagNameMap[K]
export interface ToolsDeps {
  el: El
  button: (text: string, cls: string, run: () => void) => HTMLButtonElement
  get: (name: string) => Promise<any>
  send: (name: string, data: unknown) => Promise<any>
  copy: (text: string) => Promise<boolean>
  copyFix: (ask: () => object | Promise<object>, text?: string) => HTMLElement[]
  show: (loc: string) => void
  unshow: () => void
  inspect: (el: Element) => PartLike | null
  attribute: string
  openPart: (loc: string) => boolean
  options: () => CheckOptions
  /** Clears the panel and writes a title with a way back. */
  screen: (title: string) => HTMLElement
  /** The same, while something runs. The function it returns changes the line under the title. */
  busy: (title: string, line: string) => (line: string) => void
  /** True when the person pressed Stop. Ends the busy state either way. */
  stopped: () => boolean
  /** Where windows on top of the page go. */
  root: () => ShadowRoot
  ignorePrefix: string[]
  /** Takes edits back or puts them in again, then checks the page if it was remembered. */
  move: (data: object, done: string) => Promise<void>
  problems: () => { list: Problem[]; clear: () => void }
}

export const TOOLS_CSS = `
.tools h3 { font-size: 13px; margin: 12px 0 6px; }
.tools .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.tools .tool { font: inherit; font-size: 13px; text-align: left; padding: 7px 9px; border-radius: 6px; border: 1px solid #d0d7de; background: #f6f8fa; color: #1f2328; cursor: pointer; }
.tools .tool:hover { border-color: #2f6feb; }
.find { display: flex; gap: 6px; margin: 0 0 6px; }
.find input, .change input, .change select { flex: 1; min-width: 0; font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid #d0d7de; border-radius: 6px; background: #fff; color: #1f2328; box-sizing: border-box; }
.panel .back { font: inherit; font-size: 12px; border: 0; background: none; padding: 0; margin: 0 0 6px; color: #2f6feb; cursor: pointer; }
.found li.bad, .found li.fix { border-color: #cf222e; }
.found li.look { border-color: #bf8700; }
.found li.good { border-color: #1a7f37; }
.found .bad .state, .found .fix .state { color: #cf222e; } .found .look .state { color: #9a6700; } .found .good .state { color: #1a7f37; }
.found .warn { font-weight: 600; }
.codebox { font: 12px/1.5 ui-monospace, monospace; background: #f6f8fa; color: #1f2328; border-radius: 6px; padding: 8px; overflow-x: auto; white-space: pre; margin: 6px 0; }
.change, .whatif { margin-top: 10px; }
.change label { display: block; font-size: 13px; margin: 6px 0; } .change label > * { display: block; width: 100%; margin-top: 2px; }
.change .looks { display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
.change .plainbtn, .whatif .plainbtn { font: inherit; font-size: 13px; padding: 6px 12px; border-radius: 6px; border: 1px solid #d0d7de; background: #f6f8fa; color: #1f2328; cursor: pointer; margin: 0 8px 8px 0; }
.change .muted, .whatif .muted { color: #59636e; font-size: 12px; }
.launch.crash { background: #a40e26; border-color: #ff8182; }
.phonebar { position: fixed; left: 50%; top: 8px; transform: translateX(-50%); z-index: 2147483647; font: 13px/1.4 system-ui, sans-serif; background: #1f2328; color: #fff; padding: 8px 12px; border-radius: 10px; display: flex; gap: 12px; align-items: center; }
.phonebar button { font: inherit; border: 1px solid #fff; border-radius: 6px; background: none; color: #fff; cursor: pointer; padding: 2px 10px; }
.shade { position: fixed; inset: 0; z-index: 2147483640; background: rgba(0,0,0,.6); }
.sharecard { border: 1px solid #d0d7de; border-radius: 8px; overflow: hidden; margin: 8px 0 12px; padding-bottom: 8px; }
.sharecard img, .sharecard .nopic { display: block; width: 100%; aspect-ratio: 1.91; object-fit: cover; background: #eaeef2; color: #59636e; }
.sharecard .nopic { display: grid; place-items: center; font-size: 13px; }
.sharecard b, .sharecard span { display: block; padding: 4px 10px 0; } .sharecard span { padding-top: 0; font-size: 13px; }
.panel h3 { font-size: 13px; margin: 12px 0 6px; }
.words { margin: 0; } .words dt { font-weight: 600; margin-top: 10px; } .words dd { margin: 0; }
.lang { font: inherit; font-size: 12px; border: 1px solid #d0d7de; border-radius: 5px; background: #fff; color: #1f2328; padding: 2px 4px; }
@media (prefers-color-scheme: dark) {
  .tools .tool, .change .plainbtn, .whatif .plainbtn, .codebox { background: #21262d; color: #e6edf3; border-color: #30363d; }
  .find input, .change input, .change select, .lang { background: #0d1117; color: #e6edf3; border-color: #30363d; }
  .sharecard { border-color: #30363d; } .sharecard .nopic { background: #21262d; color: #9da7b3; }
  .panel .back { color: #6ea8fe; } .change .muted, .whatif .muted { color: #9da7b3; }
  .found .bad .state, .found .fix .state { color: #ff7b72; } .found .look .state { color: #e3b341; } .found .good .state { color: #56d364; }
}
${MORE_CSS}`

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const STATE = { bad: 'Fix this', look: 'Worth a look', good: 'Fine', fix: 'Fix first', tidy: 'Nice to do' }

// ---------- looks, for people who don't know class names ----------

const SHADES = ['black', 'white', 'gray-500', 'red-600', 'orange-500', 'yellow-400', 'green-600', 'blue-600', 'purple-600', 'pink-500']
const COLOR = '(?:black|white|transparent|current|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3})(?:/\\d+)?'
const colorName = (c: string) => cap(c.replace(/-\d+$/, ''))
export interface Look { name: string; is: RegExp; choices: [string, string][] }
export const LOOKS: Look[] = [
  { name: 'Text size', is: /^text-(xs|sm|base|lg|xl|[2-9]xl)$/, choices: [['Small', 'text-sm'], ['Normal', 'text-base'], ['Large', 'text-lg'], ['Bigger', 'text-2xl'], ['Huge', 'text-4xl']] },
  { name: 'Thickness', is: /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/, choices: [['Normal', 'font-normal'], ['Medium', 'font-medium'], ['Bold', 'font-bold']] },
  { name: 'Text color', is: new RegExp(`^text-${COLOR}$`), choices: SHADES.map((s) => [colorName(s), `text-${s}`]) },
  { name: 'Background', is: new RegExp(`^bg-${COLOR}$`), choices: [['None', 'bg-transparent'], ...SHADES.map((s): [string, string] => [colorName(s), `bg-${s}`])] },
  { name: 'Corners', is: /^rounded(-(none|sm|md|lg|xl|2xl|3xl|full))?$/, choices: [['Square', 'rounded-none'], ['A bit round', 'rounded-md'], ['Round', 'rounded-xl'], ['Fully round', 'rounded-full']] },
  { name: 'Space inside', is: /^p[xy]?-[\d.]+$/, choices: [['None', 'p-0'], ['Small', 'px-3 py-1.5'], ['Medium', 'px-4 py-2'], ['Large', 'px-6 py-3']] },
  { name: 'Text position', is: /^text-(left|center|right)$/, choices: [['Left', 'text-left'], ['Middle', 'text-center'], ['Right', 'text-right']] },
]
/** Swaps one kind of look and leaves every other class alone, "hover:" and "md:" ones too. */
export function setLook(classes: string, look: Look, choice: string): string {
  const list = classes.split(/\s+/).filter(Boolean)
  const at = list.findIndex((c) => look.is.test(c))
  const rest = list.filter((c) => !look.is.test(c))
  rest.splice(at < 0 ? rest.length : at, 0, ...choice.split(' ').filter(Boolean))
  return rest.join(' ')
}

export function makeTools(d: ToolsDeps) {
  const { el, button } = d
  const failed = (title: string) => { d.stopped(); d.screen(title).append(el('p', '', "That didn't work. Is your app still running?")) }

  const findingList = (list: PageFinding[]) => {
    const ul = el('ul', 'found')
    for (const f of list) {
      const li = el('li', f.level)
      li.append(el('span', 'state', STATE[f.level]), el('b', '', cap(f.what)))
      for (const l of f.lines.slice(0, 5)) li.append(el('span', 'line', l))
      if (f.loc) {
        li.append(el('span', 'muted', placeOf(f.loc)), el('br'))
        li.addEventListener('mouseenter', () => d.show(f.loc!)); li.addEventListener('mouseleave', () => d.unshow())
      }
      if (f.problem) li.append(...(f.loc
        ? d.copyFix(() => ({ loc: f.loc, form: f.form, facts: { kind: f.kind ?? 'a part of the page', label: f.label ?? '', components: f.components ?? [] }, problem: f.problem }))
        : [copyText('Copy a fix prompt', () => `${f.problem}\n\nFix only this, with the smallest change. Then tell me in simple words what you changed.`)]))
      ul.append(li)
    }
    return ul
  }
  const copyText = (label: string, text: () => string) => {
    const b = button(label, 'copy', async () => {
      const ok = await d.copy(text())
      b.textContent = ok ? 'Copied. Paste it into your AI tool.' : "Couldn't copy. Try again."
      setTimeout(() => { b.textContent = label }, 2500)
    })
    return b
  }
  const saveNote = (kind: string, list: PageFinding[]) => d.send('pagecheck', { kind, path: location.pathname, findings: list.filter((f) => f.level !== 'good') }).catch(() => {})
  const count = (list: PageFinding[], none: string) => { const n = list.filter((f) => f.level !== 'good').length; return n ? `${n} thing${n === 1 ? '' : 's'} to look at` : none }

  // ---------- the screens ----------

  const launch = async () => {
    d.busy('Is it ready to launch?', 'Reading your code...')
    try {
      const { headline, items } = await d.get('launch')
      // This page as well: what can only be seen on screen.
      const live = accessCheck(document, d.options().parts(document), d)
      if (d.stopped()) return
      const body = d.screen(headline)
      const ul = el('ul', 'found')
      for (const i of items) {
        const li = el('li', i.level)
        li.append(el('span', 'state', STATE[i.level as keyof typeof STATE]), el('b', '', i.title), el('span', 'line', i.why))
        for (const p of i.places.slice(0, 4)) {
          const text = `${p.file}, line ${p.line}`
          const s = el('span', 'muted line', p.note ? `${text} ("${p.note}")` : text)
          if (p.loc) { s.addEventListener('mouseenter', () => d.show(p.loc)); s.addEventListener('mouseleave', () => d.unshow()) }
          li.append(s)
        }
        if (i.places.length > 4) li.append(el('span', 'muted line', `and ${i.places.length - 4} more`))
        li.append(copyText('Copy a fix prompt', () => i.prompt))
        ul.append(li)
      }
      if (ul.children.length) body.append(ul)
      const see = live.filter((f) => f.level === 'bad').length
      if (see) body.append(el('p', '', `On this page, ${see} thing${see === 1 ? ' is' : 's are'} hard to use for some people.`), button('Show them', 'plainbtn', access))
      body.append(el('p', 'muted', 'Try these too before you launch:'), button('Does it fit a phone?', 'plainbtn', () => void phone()), button('What if the server fails?', 'plainbtn', () => void whatIf()))
      body.append(el('p', 'muted', "This reads your code. It can't see how your server is set up, so it helps, but it is not a guarantee."))
    } catch { failed('Is it ready to launch?') }
  }

  const access = () => {
    const list = accessCheck(document, d.options().parts(document), d)
    void saveNote('access', list)
    const body = d.screen(count(list, 'Everyone should be able to use this page'))
    if (list.length) body.append(findingList(list))
    body.append(el('p', 'muted', 'Checked on this page: names, labels, headings, colors and keyboard use. A person trying it with a keyboard or a screen reader will find more.'))
  }

  const phone = async () => {
    d.busy('Does it fit a phone?', 'Opening a hidden copy of your page, as wide as a small phone...')
    try {
      const list = await phoneCheck(d.options(), d)
      if (d.stopped()) return
      void saveNote('phone', list)
      const body = d.screen(count(list, 'It fits a phone'))
      if (list.length) body.append(findingList(list))
      body.append(button('Look at it at phone size', 'plainbtn', () => void phoneView()))
      body.append(el('p', 'muted', `Checked at ${PHONE.width} pixels wide, like a small phone, in this browser. A real phone can still differ a little.`))
    } catch { failed('Does it fit a phone?') }
  }

  let closeView = () => {}
  const phoneView = async () => {
    closeView()
    const root = d.root()
    const shade = el('div', 'shade')
    const bar = el('div', 'phonebar')
    bar.append(el('span', '', 'This is a copy. Nothing you do in it is saved, ordered or deleted.'))
    root.append(shade, bar)
    const height = Math.min(PHONE.height, innerHeight - 70)
    const copy = await openCopy({ ...d.options(), size: { width: PHONE.width, height } }).catch(() => null)
    closeView = () => { copy?.remove(); shade.remove(); bar.remove(); closeView = () => {} }
    if (!copy) return closeView()
    copy.frame.removeAttribute('aria-hidden'); copy.frame.title = 'Your app at phone size'
    Object.assign(copy.frame.style, { inset: 'auto', left: `calc(50vw - ${PHONE.width / 2}px)`, top: '56px', opacity: '1', pointerEvents: 'auto', zIndex: '2147483641', borderRadius: '18px', background: '#fff', boxShadow: '0 0 0 8px #1f2328' })
    const done = button('Close', '', () => closeView())
    bar.append(done); done.focus()
    shade.addEventListener('click', () => closeView())
    void ready(copy, d.options())
  }

  const whatIf = async () => {
    const step = d.busy('What if the server fails?', 'Starting...')
    try {
      const { findings, skipped } = await whatIfPage(d.options(), step)
      if (d.stopped()) return
      void saveNote('whatif', findings)
      const body = d.screen(!findings.length ? "This page doesn't talk to a server" : count(findings, 'It copes well with server trouble'))
      if (findings.length) body.append(findingList(findings))
      if (skipped) body.append(el('p', 'muted', `${skipped} more part${skipped === 1 ? '' : 's'} on this page were not tried.`))
      body.append(el('p', 'muted', "Acted out in a hidden copy: a server error, a slow server, an empty answer and a logged-out one. Your real server was not touched. Data that your server puts into the page before it arrives can't be tried this way."))
    } catch { failed('What if the server fails?') }
  }

  const changes = async () => {
    d.busy('What did the last edit change?', 'Reading the edit...')
    try {
      const c = await d.get('changes')
      if (d.stopped()) return
      if (c.off) return void d.screen('What did the last edit change?').append(el('p', '', 'Undo is turned off in your settings, so WhatsThis does not keep track of edits.'))
      const body = d.screen(c.headline)
      if (!c.files.length) body.append(el('p', '', 'Ask your AI for a change, then come back here.'))
      const ul = el('ul', 'found')
      for (const f of c.files) {
        const li = el('li', f.warn.length ? 'look' : '')
        li.append(el('b', '', f.file))
        for (const l of f.warn) li.append(el('span', 'line warn', l))
        for (const l of f.lines) li.append(el('span', 'line', l))
        if (f.warn.length) li.append(copyText('Ask your AI about this', () => `You just edited ${f.file}. I noticed: ${f.warn.join(' ')} Was that on purpose? If not, put it right with the smallest change. Tell me in simple words.`))
        ul.append(li)
      }
      body.append(ul)
      return c.files.length > 0
    } catch { failed('What did the last edit change?') }
  }

  const map = async () => {
    d.busy('Map of your app', 'Reading your code...')
    try {
      const { map: m, markdown } = await d.get('map')
      if (d.stopped()) return
      const body = d.screen(`Your app has ${m.pages.length} page${m.pages.length === 1 ? '' : 's'}`)
      const ul = el('ul', 'found')
      for (const p of m.pages) {
        const li = el('li')
        li.append(el('b', '', p.route), el('span', 'muted line', p.file))
        if (p.parts.length) li.append(el('span', 'line', `Parts: ${p.parts.slice(0, 8).join(', ')}${p.parts.length > 8 ? ` and ${p.parts.length - 8} more` : ''}`))
        if (p.calls.length) li.append(el('span', 'line', `Server: ${p.calls.map((c: any) => c.text).join(', ')}`))
        if (p.data.length) li.append(el('span', 'line', `Data: ${p.data.map((c: any) => c.text).join(', ')}`))
        ul.append(li)
      }
      body.append(ul)
      if (m.shared.length) body.append(el('p', 'muted', `Used on more than one page, so a change there shows in several places: ${m.shared.slice(0, 6).join(', ')}`))
      if (m.unused.length) body.append(el('p', 'muted', `Maybe not used: ${m.unused.slice(0, 6).join(', ')}${m.unused.length > 6 ? ` and ${m.unused.length - 6} more` : ''}`))
      body.append(copyText('Copy the map for your AI', () => markdown), ' ', button('Save it as a file', 'copy', () => {
        const a = el('a'); a.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' })); a.download = 'app-map.md'
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }))
    } catch { failed('Map of your app') }
  }

  const where = async (query: string) => {
    if (!query.trim()) return
    d.busy(`Where is "${query.trim().slice(0, 40)}"?`, 'Looking through your code...')
    try {
      const { hits } = await d.send('where', { query })
      if (d.stopped()) return
      const body = d.screen(hits.length ? 'This looks right' : 'Nothing matches those words')
      body.append(finder(query))
      if (!hits.length) body.append(el('p', '', 'Try the words you see on the page, like "pay button".'))
      const ul = el('ul', 'found')
      for (const h of hits) {
        const li = el('li')
        const here = h.loc && document.querySelector(`[${d.attribute}="${h.loc.replace(/["\\]/g, '\\$&')}"]`)
        li.append(el('b', '', cap(h.what)))
        if (h.does && h.does !== 'Nothing runs when you use it.') li.append(el('span', 'line', h.does))
        li.append(el('span', 'muted line', `${h.file}, line ${h.line}${here ? '. On this page.' : ''}`))
        if (here) {
          li.addEventListener('mouseenter', () => d.show(h.loc)); li.addEventListener('mouseleave', () => d.unshow())
          li.append(button('Show me', 'copy', () => d.openPart(h.loc)))
        }
        ul.append(li)
      }
      body.append(ul)
    } catch { failed('Where is it?') }
  }
  const finder = (value = '') => {
    const form = el('form', 'find')
    const box = el('input'); box.type = 'search'; box.placeholder = 'Where is... the pay button?'; box.value = value; box.setAttribute('aria-label', 'Where is it in the code?')
    // Your app's own keyboard shortcuts shouldn't react to this.
    for (const t of ['keydown', 'keyup', 'keypress'] as const) box.addEventListener(t, (e) => { if (e.key !== 'Escape') e.stopPropagation() })
    const go = el('button', 'plainbtn', 'Find'); go.type = 'submit'; go.style.margin = '0'
    form.append(box, go)
    form.addEventListener('submit', (e) => { e.preventDefault(); e.stopPropagation(); void where(box.value) })
    return form
  }

  const crash = async () => {
    const { list, clear } = d.problems()
    d.busy('What went wrong?', 'Finding the line...')
    try {
      const told = await Promise.all([...list].sort((a, b) => Number(b.crash) - Number(a.crash) || b.at - a.at).slice(0, 5).map(async (p) => ({ p, c: await d.send('crash', { message: p.message, frames: p.fixed ?? await yourFrames(p.frames), path: location.pathname }) })))
      if (d.stopped()) return
      const body = d.screen(list.length ? 'What went wrong' : 'No errors right now')
      const ul = el('ul', 'found')
      for (const { p, c } of told) {
        const li = el('li', p.crash ? 'bad' : 'look')
        li.append(el('span', 'state', p.crash ? 'Error' : 'Warning'), el('b', '', c.title), el('span', 'line', c.why), el('span', 'line', `What helps: ${c.fix}`))
        if (c.file) li.append(el('span', 'muted line', `${c.file}, line ${c.line}${p.count > 1 ? `. Happened ${p.count} times.` : ''}`))
        if (c.code) li.append(el('div', 'codebox', c.code))
        li.append(copyText('Copy a fix prompt', () => c.prompt))
        ul.append(li)
      }
      body.append(ul)
      if (list.length) body.append(button('Clear the list', 'plainbtn', () => { clear(); void crash() }))
    } catch { failed('What went wrong?') }
  }

  const shifts = watchShifts()
  const speed = () => {
    const list = speedCheck(document, shifts.list, d)
    void saveNote('speed', list)
    const body = d.screen(count(list, 'Nothing here makes it slow'))
    if (list.length) body.append(findingList(list))
    body.append(el('p', 'muted', 'Measured on this page, on your computer. Your code itself always loads slower here than in the finished app, so that is not counted.'))
  }

  const share = async () => {
    d.busy('How does the shared link look?', 'Reading the page the way WhatsApp does...')
    try {
      const html = await (await fetch(location.href, { headers: { Accept: 'text/html' }, cache: 'no-store' })).text()
      const c = shareCard(html, location.href)
      if (d.stopped()) return
      void saveNote('share', c.findings)
      const body = d.screen('How the shared link looks')
      const card = el('div', 'sharecard keep')
      if (c.image) { const i = el('img'); i.src = c.image; i.alt = ''; i.addEventListener('error', () => i.replaceWith(el('div', 'nopic', 'The picture did not load'))); card.append(i) } else card.append(el('div', 'nopic', 'No picture'))
      card.append(el('b', '', c.title || location.host), el('span', 'line', c.description), el('span', 'muted line', location.host))
      body.append(card)
      if (c.findings.length) body.append(findingList(c.findings))
      body.append(el('p', 'muted', 'WhatsApp, X, Slack and others read only what your server sends, before any of your code runs. Each draws it a little differently, and they keep an old picture for a while.'))
    } catch { failed('How does the shared link look?') }
  }

  const people = async () => {
    d.busy('What does it know about people?', 'Reading your code...')
    try {
      const { report: r, markdown } = await d.get('data')
      if (d.stopped()) return
      const body = d.screen('What your app knows about people')
      const block = (title: string, list: { what: string; places: { file: string; line: number }[] }[], none: string) => {
        body.append(el('h3', '', title))
        if (!list.length) return void body.append(el('p', 'muted', none))
        const ul = el('ul', 'found')
        for (const i of list) { const li = el('li'); li.append(el('b', '', i.what), el('span', 'muted line', i.places.slice(0, 3).map((p) => `${p.file}, line ${p.line}`).join('; '))); ul.append(li) }
        body.append(ul)
      }
      block('What it asks for', r.asks, 'No boxes for personal details found.')
      block('What it keeps', r.keeps, 'Nothing found.')
      block('Who else gets something', r.shares, 'No outside services found.')
      for (const l of r.look) body.append(el('p', '', l))
      body.append(copyText('Ask your AI for a privacy page', () => `Write a short, honest privacy page for my app in simple words, from these facts. Leave blanks like [your email] for what you don't know, and don't make anything up.\n\n${markdown}`), ' ', copyText('Copy the list', () => markdown))
      body.append(el('p', 'muted', 'It reads the code in this folder only. It is a starting point, not legal advice.'))
    } catch { failed('What does it know about people?') }
  }

  const ago = (at: number) => { const m = Math.round((Date.now() - at) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago` }
  const timeline = async () => {
    d.busy('Earlier versions', 'Reading your edits...')
    try {
      const t = await d.get('timeline')
      if (d.stopped()) return
      const body = d.screen('Earlier versions')
      if (t.off) return void body.append(el('p', '', 'Undo is turned off in your settings, so WhatsThis does not keep track of edits.'))
      if (!t.edits.length) return void body.append(el('p', '', 'No edits yet. WhatsThis keeps the last 30 from the moment you first open your app with it.'))
      const ul = el('ul', 'found')
      t.edits.forEach((e: any, i: number) => {
        const li = el('li')
        const lines = e.said.files.flatMap((f: any) => [...f.warn, ...f.lines])
        li.append(el('b', '', ago(e.at)), el('span', 'muted line', e.files.slice(0, 3).map((f: any) => f.file.split('/').pop()).join(', ') + (e.files.length > 3 ? ` and ${e.files.length - 3} more` : '')))
        for (const l of lines.slice(0, 3)) li.append(el('span', 'line', l))
        li.append(button(i ? `Go back to before this (${i + 1} edits)` : 'Go back to before this', 'copy', () => void d.move({ back: e.rev }, 'Went back to an earlier version')))
        ul.append(li)
      })
      body.append(ul, el('p', 'muted', 'Going back changes your source files, and only those. "Put the edit back" on the first screen brings the edits in again, one at a time.'))
    } catch { failed('Earlier versions') }
  }

  const words = () => {
    const body = d.screen('Words explained')
    const at = getLang() === 'hinglish' ? 2 : getLang() === 'hi' ? 3 : 1
    const list = el('dl', 'words keep')
    for (const w of WORDS) list.append(el('dt', '', w[0]), el('dd', '', w[at]))
    body.append(list)
  }

  const more = makeMore(d, { findingList, copyText, saveNote, count, failed, state: STATE })

  /** The part of the first screen with everything else on it. */
  const menu = (openTour: () => void, language: HTMLElement) => {
    const box = el('div', 'tools')
    let grid = el('div', 'grid')
    const tool = (text: string, hint: string, run: () => void) => { const b = button(text, 'tool', run); b.title = hint; grid.append(b) }
    const group = (title: string) => { grid = el('div', 'grid'); box.append(el('h3', '', title), grid) }
    box.append(el('h3', '', 'Find something'), finder())
    const n = d.problems().list.length
    group('Check it before others use it')
    if (n) tool(`What went wrong? (${n})`, 'Errors your app had, in plain words', () => void crash())
    tool('Is it ready to launch?', 'What to fix before other people use it', () => void launch())
    tool('Do all pages open?', 'Opens every page, also the ones you are not looking at', () => void more.pages())
    tool('Do the forms cope?', 'Empty, odd input, pressed twice', () => void more.forms())
    tool('Who can get in?', 'Database rules, server addresses, passwords', () => void more.safety())
    tool('What if the server fails?', 'Errors, slow answers, empty answers, logged out', () => void whatIf())
    tool('Does it fit a phone?', 'What sticks out, is cut off or too small to tap', () => void phone())
    tool('Can everyone use it?', 'Names, labels, colors, keyboard', access)
    tool('Why does it feel slow?', 'Big pictures, slow or repeated calls, a page that jumps', speed)
    tool('How does the shared link look?', 'On WhatsApp, X, Slack', () => void share())
    tool('What could cost you money?', 'Paid services, and calls that run too often', () => void more.money())
    tool('Settings your app needs', 'Names from .env, what is missing, where to find it', () => void more.settings())
    tool('Things to try yourself', 'A checklist made for this app', () => void more.totry())
    tool('Health report', 'Everything on one page, to keep or to send', () => void more.report())
    group('Understand it')
    tool('What did the last edit change?', 'In plain words, file by file', () => void changes())
    tool('Earlier versions', 'Go back to before any of the last edits', () => void timeline())
    tool("What's on this page?", 'Everything you can click or type in', openTour)
    tool('Map of your app', 'Pages, parts, server calls and data', () => void map())
    tool('What does it know about people?', 'Personal details, where they are kept, who gets them', () => void people())
    tool('What can be thrown away?', 'Files, code and packages that nothing uses', () => void more.left())
    tool('README and notes for your AI', 'Made from your code', () => void more.handover())
    tool('Words explained', 'API, state, 404 and more', words)
    box.append(language)
    return box
  }

  // ---------- on a card ----------

  /** "What if the server fails?" for one part. */
  const whatIfInto = (target: HTMLElement, loc: string) => {
    const b = button('What if the server fails?', 'plainbtn', async () => {
      b.disabled = true; b.textContent = 'Trying it in a hidden copy...'
      try {
        const f = await whatIfPart(d.options(), loc)
        target.textContent = ''
        if (!f) return void target.append(el('p', 'muted', "WhatsThis couldn't find this part in a fresh copy of the page. It may only appear after something else."))
        void saveNote('whatif', [f])
        target.append(findingList([f]))
      } catch { b.disabled = false; b.textContent = "That didn't work. Try again." }
    })
    target.append(b)
  }

  /** "Change the words or the look": writes to your code, with Undo. */
  const changeInto = (target: HTMLElement, info: PartLike) => {
    const loc = `${info.location.file}:${info.location.line}:${info.location.column}`
    const shown = () => { const e = info.element as HTMLElement; return (e.innerText ?? e.textContent ?? '').replace(/\s+/g, ' ').trim() || e.getAttribute('placeholder') || e.getAttribute('alt') || e.getAttribute('aria-label') || '' }
    const start = button('Change the words or the look', 'plainbtn', async () => {
      start.disabled = true
      let e: { text: string | null; why?: string; classes: string | null; tailwind: boolean }
      const words = shown()
      try { e = await d.send('editable', { loc, shown: words }) } catch { start.disabled = false; return }
      target.textContent = ''
      const places = document.querySelectorAll(`[${d.attribute}="${loc.replace(/["\\]/g, '\\$&')}"]`).length
      const quiet = (x: HTMLElement) => { for (const t of ['keydown', 'keyup', 'keypress'] as const) x.addEventListener(t, (k) => { if (k.key !== 'Escape') k.stopPropagation() }) }
      let text: HTMLInputElement | null = null
      let classes = e.classes ?? ''
      if (e.text !== null) {
        const l = el('label', '', 'Words')
        text = el('input'); text.value = e.text; quiet(text); l.append(text); target.append(l)
      } else target.append(el('p', 'muted', e.why ?? ''))
      const looks = e.classes !== null && e.tailwind
      if (looks) {
        const raw = el('input'); raw.value = classes; raw.spellcheck = false; quiet(raw)
        const grid = el('div', 'looks')
        const pickers = LOOKS.map((look) => {
          const l = el('label', '', look.name)
          const s = el('select')
          const set = () => {
            const now = classes.split(/\s+/).filter((c) => look.is.test(c)).join(' ')
            s.textContent = ''
            const same = el('option', '', now && !look.choices.some(([, c]) => c === now) ? `As it is (${now})` : 'As it is'); same.value = now; s.append(same)
            for (const [name, c] of look.choices) { const o = el('option', '', name); o.value = c; o.selected = c === now; s.append(o) }
          }
          s.addEventListener('change', () => { classes = setLook(classes, look, s.value); raw.value = classes })
          set(); l.append(s); grid.append(l)
          return set
        })
        raw.addEventListener('input', () => { classes = raw.value; pickers.forEach((set) => set()) })
        const l = el('label', '', 'Class names (Tailwind)'); l.append(raw)
        target.append(grid, l)
      }
      if (e.text === null && !looks) { if (e.classes !== null && !e.tailwind) target.append(el('p', 'muted', 'Its look is set in your CSS, so ask your AI to change it.')); return }
      if (places > 1) target.append(el('p', 'muted', `This part shows ${places} times on this page. All of them change.`))
      const says = el('p', 'muted')
      const save = button('Save it in my code', 'run', async () => {
        save.disabled = true
        const r = await d.send('edit', { loc, shown: words, wasText: e.text ?? undefined, text: text?.value, wasClasses: e.classes ?? undefined, classes: looks ? classes : undefined }).catch(() => ({ ok: false, reason: "That didn't work. Is your app still running?" }))
        save.disabled = false
        if (!r.ok) { says.textContent = r.reason; return }
        target.textContent = ''
        const done = el('p', '', `Saved in ${r.file.split('/').pop()}, line ${r.line}.`)
        const undo = button('Undo', 'plainbtn', async () => {
          undo.disabled = true
          const u = await d.send('undo', { rev: r.rev }).catch(() => ({ ok: false, reason: "That didn't work. Try again." }))
          if (u.ok) { undo.remove(); done.textContent = 'Undone. Your code is as it was.' } else { done.textContent = u.reason; undo.disabled = false }
        })
        target.append(done, undo)
      })
      target.append(save, says)
      text?.focus()
    })
    target.append(start)
  }

  return { menu, crash, changes, whatIfInto, changeInto, wishInto: more.wishInto, destroy: () => { closeView(); shifts.stop() } }
}
