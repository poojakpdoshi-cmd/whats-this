/** The screens to start from: "What should I do next?", first steps, and the three boxes you type into (an error, a file, a package). */
import { TOOLS, type ToolInfo } from './finder.js'
import type { MoreHelpers } from './more.js'
import type { ToolsDeps } from './tools.js'

export const START_CSS = `
.tools .next { display: block; width: 100%; box-sizing: border-box; font: inherit; font-weight: 600; text-align: left; padding: 9px 12px; margin: 10px 0 0; border-radius: 6px; border: 1px solid #2f6feb; background: #ddf4ff; color: #0a3069; cursor: pointer; }
.tools .next span { display: block; font-weight: 400; font-size: 12px; }
.panel .found + .copy { display: block; margin: 0 0 8px; }
.first { border: 1px solid #d0d7de; border-radius: 8px; padding: 8px 12px; margin: 0 0 12px; }
.first h3 { margin-top: 0; } .first ol { margin: 0 0 4px; padding-left: 20px; } .first li { margin: 3px 0; } .first li.done { color: #59636e; text-decoration: line-through; }
.ask textarea, .ask input { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid #d0d7de; border-radius: 6px; margin: 4px 0 8px; background: #fff; color: #1f2328; }
.ask textarea { font: 12px/1.5 ui-monospace, monospace; resize: vertical; }
.found .place { display: flex; gap: 8px; align-items: baseline; justify-content: space-between; }
.panel .linkish { font: inherit; font-size: 12px; border: 0; background: none; padding: 0; margin: 0 0 0 8px; color: #2f6feb; cursor: pointer; }
.found li.off > *:not(.offline) { display: none; }
@media (prefers-color-scheme: dark) {
  .tools .next { background: #121d2f; color: #cae8ff; border-color: #388bfd; } .first { border-color: #30363d; } .first li.done { color: #9da7b3; }
  .ask textarea, .ask input { background: #0d1117; color: #e6edf3; border-color: #30363d; } .panel .linkish { color: #6ea8fe; }
}
`

const FIRST = 'whats-this:first'
type Step = 'click' | 'remember' | 'next'
const steps = (): string[] => { try { return JSON.parse(localStorage.getItem(FIRST) ?? '[]') } catch { return ['off'] } }
/** Ticks off one of the first steps. */
export function did(step: Step | 'off'): void { try { const s = steps(); if (!s.includes(step)) localStorage.setItem(FIRST, JSON.stringify([...s, step])) } catch { /* storage is off */ } }

export function makeStart(d: ToolsDeps, h: MoreHelpers, run: (id: string) => void) {
  const { el, button } = d

  /** "Not a problem": one press for one place, a choice when there are more. */
  const hideInto = (li: HTMLElement, item: { title: string; places: { file: string; line: number; key?: string }[] }) => {
    const places = item.places.filter((p) => p.key)
    if (!places.length) return
    const hide = async (list: typeof places, done: () => void) => {
      try { for (const p of list) await d.send('hide', { key: p.key, what: `${item.title} (${p.file}, line ${p.line})` }); done() } catch { ask.textContent = "That didn't work. Try again." }
    }
    const gone = () => {
      li.classList.add('off')
      const back = button('Undo', 'linkish', async () => { for (const p of places) await d.send('hide', { key: p.key, what: '', back: true }).catch(() => {}); li.classList.remove('off'); note.remove(); ask.disabled = false })
      const note = el('span', 'muted offline', `Hidden: ${item.title}. No check shows it again. `)
      note.append(back)
      li.append(note)
    }
    const ask = button('Not a problem', 'linkish', () => {
      ask.disabled = true
      if (places.length === 1) return void hide(places, gone)
      const box = el('div')
      box.append(el('span', 'muted line', 'Which one is fine as it is?'))
      for (const p of places.slice(0, 8)) {
        const row = el('span', 'muted place', `${p.file}, line ${p.line}`)
        const b = button('Hide', 'linkish', () => { b.disabled = true; void hide([p], () => { b.textContent = 'Hidden' }) })
        row.append(b); box.append(row)
      }
      box.append(button(`Hide all ${places.length}`, 'linkish', () => void hide(places, () => { box.remove(); gone() })))
      ask.replaceWith(box)
    })
    li.append(ask)
  }

  const next = async () => {
    const title = 'What should I do next?'
    did('next')
    d.busy(title, 'Reading your code and the last checks...')
    try {
      const r = await d.get('next')
      if (d.stopped()) return
      const body = d.screen(r.headline)
      const errors = d.problems().list.length
      if (errors) body.append(el('p', '', 'Your app had an error just now. Start with that.'), button('What went wrong?', 'run', () => run('crash')))
      if (r.line) body.append(el('p', 'muted', r.line))
      const ul = el('ul', 'found')
      for (const t of r.top) {
        const li = el('li', t.level)
        li.append(el('span', 'state', h.state[t.level]), el('b', '', t.title), el('span', 'line', t.why))
        for (const p of t.places.slice(0, 3)) {
          const s = el('span', 'muted line', `${p.file}, line ${p.line}${p.note ? ` ("${p.note}")` : ''}`)
          if (p.loc) { s.addEventListener('mouseenter', () => d.show(p.loc)); s.addEventListener('mouseleave', () => d.unshow()) }
          li.append(s)
        }
        if (t.places.length > 3) li.append(el('span', 'muted line', `and ${t.places.length - 3} more`))
        if (t.prompt) li.append(h.copyText('Copy a fix prompt', () => t.prompt))
        hideInto(li, t)
        ul.append(li)
      }
      if (r.top.length) body.append(ul)
      else body.append(el('p', '', 'Your code looks fine to WhatsThis. Try the checks below: they press the buttons for you.'))
      if (r.top.filter((t: any) => t.prompt).length > 1) body.append(h.copyText('Copy all of these as one message', () => r.prompt), ' ')
      body.append(button(r.top.length ? 'I fixed something. Look again' : 'Look again', 'plainbtn', () => void next()))
      if (r.total) body.append(el('p', 'muted', `${r.total} thing${r.total === 1 ? '' : 's'} fixed so far.`))
      if (r.notLooked.length) {
        body.append(el('h3', '', 'Not looked at since your last edit'))
        for (const n of r.notLooked.slice(0, 3)) { const t = TOOLS.find((x) => x.name === n); if (t) body.append(button(n, 'plainbtn', () => run(t.id))) }
      }
      if (r.rest.length) {
        body.append(el('h3', '', 'After these'))
        const more = el('ul', 'found')
        for (const t of r.rest.slice(0, 8)) { const li = el('li', t.level); li.append(el('span', 'line', t.title)); more.append(li) }
        body.append(more)
        if (r.rest.length > 8) body.append(el('p', 'muted', `and ${r.rest.length - 8} more`))
      }
      const hidden = Object.entries(r.hidden as Record<string, string>)
      if (hidden.length) {
        body.append(el('h3', '', 'You said: not a problem'))
        for (const [key, what] of hidden) { const row = el('span', 'muted line', what); row.append(button('Show it again', 'linkish', async () => { await d.send('hide', { key, what: '', back: true }).catch(() => {}); void next() })); body.append(row) }
      }
    } catch { h.failed(title) }
  }

  /** On the first screen until you have done them once, or don't want them. */
  const firstSteps = (): HTMLElement | null => {
    const done = steps()
    const list: [Step, string][] = [['click', 'Hold Alt (Option on Mac) and click any part of your page.'], ['remember', 'Press "Remember how it works now", then ask your AI for a change.'], ['next', 'Press "What should I do next?".']]
    if (done.includes('off') || list.every(([s]) => done.includes(s))) return null
    const box = el('div', 'first')
    const ol = el('ol')
    for (const [s, text] of list) ol.append(el('li', done.includes(s) ? 'done' : '', text))
    box.append(el('h3', '', 'New here? Try these three'), ol, button('Hide this', 'linkish', () => { did('off'); box.remove() }))
    return box
  }

  /** A box to type in, and what comes of it. */
  const asking = (o: { title: string; label: string; hint: string; go: string; big?: boolean; about: string; answer: (text: string, out: HTMLElement) => Promise<void> }) => (value = '') => {
    const body = d.screen(o.title)
    const form = el('form', 'ask')
    const box = o.big ? el('textarea') : el('input')
    if (box instanceof HTMLTextAreaElement) box.rows = 5
    box.id = 'wt-ask'; box.placeholder = o.hint; box.value = value
    for (const t of ['keydown', 'keyup', 'keypress'] as const) box.addEventListener(t, (e) => { if ((e as KeyboardEvent).key !== 'Escape') e.stopPropagation() })
    const l = el('label', '', o.label); l.htmlFor = 'wt-ask'
    const go = el('button', 'run', o.go); go.type = 'submit'
    const out = el('div')
    form.append(l, box, go)
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); e.stopPropagation()
      if (!box.value.trim()) return box.focus()
      go.disabled = true; out.textContent = 'One moment...'
      try { const fresh = el('div'); await o.answer(box.value, fresh); out.replaceChildren(fresh) } catch { out.textContent = "That didn't work. Is your app still running?" }
      go.disabled = false
    })
    body.append(form, out, el('p', 'muted', o.about))
    if (value) form.requestSubmit(); else box.focus()
  }

  const pasted = asking({
    title: 'Explain an error', label: 'Paste the message, or the whole log', hint: 'For example: Error: listen EADDRINUSE: address already in use :::5173', go: 'Explain it', big: true,
    about: 'From the terminal, or from the place your app lives (Vercel, Netlify and the like). It stays on your computer.',
    answer: async (text, out) => {
      const c = await d.send('pasted', { text: text.slice(-20_000) })
      const ul = el('ul', 'found'); const li = el('li', 'bad')
      li.append(el('b', '', c.title), el('span', 'line', c.why), el('span', 'line', `What helps: ${c.fix}`))
      if (c.file) li.append(el('span', 'muted line', `${c.file}, line ${c.line}`))
      if (c.code) li.append(el('div', 'codebox', c.code))
      li.append(h.copyText('Copy a fix prompt', () => c.prompt))
      ul.append(li); out.append(ul)
    },
  })

  const file = asking({
    title: 'What is this file?', label: 'A file your AI talks about', hint: 'For example: useAuth, Header.tsx or package.json', go: 'Tell me',
    about: 'Read from your code. No AI model.',
    answer: async (name, out) => {
      const { about: a, others } = await d.send('file', { name })
      if (!a) return void out.append(el('p', '', 'No file here has that name. Check the spelling, or type only a part of it.'))
      const ul = el('ul', 'found'); const li = el('li', 'good')
      li.append(el('span', 'muted line', a.file), el('b', '', a.title), ...a.lines.map((l: string) => el('span', 'line', l)), el('span', 'line warn', `Can you delete it? ${a.remove}`))
      ul.append(li); out.append(ul)
      if (others.length) { out.append(el('p', 'muted', 'The name also fits:')); for (const f of others) out.append(button(f, 'plainbtn', () => file(f))) }
    },
  })

  const pack = asking({
    title: 'Is this package real?', label: 'The package your AI wants to add', hint: 'For example: npm install zustand', go: 'Ask npm',
    about: 'AI tools sometimes make up names, and bad people register them. Only the name is sent to npm, the place all packages come from.',
    answer: async (name, out) => {
      const v = await d.send('package', { name })
      const ul = el('ul', 'found'); const li = el('li', v.level)
      li.append(el('b', '', v.title), ...v.lines.map((l: string) => el('span', 'line', l)))
      ul.append(li); out.append(ul)
    },
  })

  const toolButtons = (list: ToolInfo[]) => { const box = el('div', 'tools'); const grid = el('div', 'grid'); box.append(grid); for (const t of list) { const b = button(t.name, 'tool', () => run(t.id)); b.title = t.about; grid.append(b) } return box }
  return { next, firstSteps, pasted, file, pack, hideInto, toolButtons }
}
