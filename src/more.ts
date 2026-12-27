/** More screens for the panel: pages, forms, who can get in, settings, costs, leftovers, things to try, the report, and "ask for a change". */
import { allPages } from './pagecheck.js'
import { formCheck } from './forms.js'
import type { PageFinding } from './findings.js'
import type { PartLike } from './check.js'
import type { ToolsDeps } from './tools.js'

export interface MoreHelpers {
  findingList: (list: PageFinding[]) => HTMLElement
  copyText: (label: string, text: () => string) => HTMLElement
  saveNote: (kind: string, list: PageFinding[]) => Promise<unknown>
  count: (list: PageFinding[], none: string) => string
  failed: (title: string) => void
  state: Record<string, string>
  hideInto: (li: HTMLElement, item: any) => void
}

export const MORE_CSS = `
.try { display: block; padding: 6px 0; font-size: 13px; cursor: pointer; }
.try input { margin: 0 8px 0 0; vertical-align: -1px; }
.try .muted { display: block; margin-left: 21px; }
.try.done > span { text-decoration: line-through; opacity: .6; }
.preview { max-height: 180px; overflow: auto; }
.wish { margin-top: 2px; }
.wish textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; padding: 6px 8px; border: 1px solid #d0d7de; border-radius: 6px; background: #fff; color: #1f2328; margin: 4px 0 8px; }
@media (prefers-color-scheme: dark) { .wish textarea { background: #0d1117; color: #e6edf3; border-color: #30363d; } }
`

export function makeMore(d: ToolsDeps, h: MoreHelpers) {
  const { el, button } = d
  const quiet = (x: HTMLElement) => { for (const t of ['keydown', 'keyup', 'keypress'] as const) x.addEventListener(t, (k) => { if (k.key !== 'Escape') k.stopPropagation() }) }
  const saveFile = (label: string, name: string, type: string, text: () => string) => button(label, 'copy', () => {
    const a = el('a'); a.href = URL.createObjectURL(new Blob([text()], { type })); a.download = name
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
  /** Reads something from the code, then draws it. */
  const reading = (title: string, name: string, draw: (r: any) => void) => async () => {
    d.busy(title, 'Reading your code...')
    try {
      const r = await d.get(name)
      if (!d.stopped()) draw(r)
    } catch { h.failed(title) }
  }
  const items = (list: any[]) => {
    const ul = el('ul', 'found')
    for (const i of list) {
      const li = el('li', i.level)
      li.append(el('span', 'state', h.state[i.level]), el('b', '', i.title), el('span', 'line', i.why))
      for (const p of i.places.slice(0, 5)) li.append(el('span', 'muted line', `${p.file}, line ${p.line}${p.note ? ` (${p.note})` : ''}`))
      if (i.places.length > 5) li.append(el('span', 'muted line', `and ${i.places.length - 5} more`))
      li.append(h.copyText('Copy a fix prompt', () => i.prompt))
      h.hideInto(li, i)
      ul.append(li)
    }
    return ul
  }
  const plain = (lines: [string, string][]) => { const ul = el('ul', 'found'); for (const [b, s] of lines) { const li = el('li'); li.append(el('b', '', b), el('span', 'muted line', s)); ul.append(li) } return ul }

  const pages = async () => {
    const title = 'Do all pages open?'
    const step = d.busy(title, 'Finding your pages...')
    try {
      const { kind, pages: list } = await d.get('pages')
      const { findings, skipped } = await allPages(d.options(), kind, list, step)
      if (d.stopped()) return
      void h.saveNote('pages', findings)
      const n = findings.filter((f) => f.what.startsWith('the page')).length
      const body = d.screen(h.count(findings, n === 1 ? 'Your page opens' : `All ${n} pages open`))
      body.append(h.findingList(findings))
      if (skipped.length) body.append(el('p', 'muted', `Not opened: ${skipped.slice(0, 6).join(', ')}${skipped.length > 6 ? ` and ${skipped.length - 6} more` : ''}. These need a real address, or could sign you out.`))
      body.append(el('p', 'muted', 'Each was opened in a hidden copy, as the person who is signed in now. Nothing was saved, ordered or deleted.'))
    } catch { h.failed(title) }
  }

  const forms = async () => {
    const title = 'Do the forms cope?'
    const step = d.busy(title, 'Finding the forms on this page...')
    try {
      const { findings, skipped } = await formCheck(d.options(), d.inspect, step)
      if (d.stopped()) return
      void h.saveNote('forms', findings)
      const body = d.screen(findings.length ? h.count(findings, 'The forms cope well') : 'There is no form on this page')
      if (findings.length) body.append(h.findingList(findings))
      else body.append(el('p', '', 'Boxes that are not in a form are not tried. A form inside a pop-up is not seen either.'))
      if (skipped) body.append(el('p', 'muted', `${skipped} more form${skipped === 1 ? '' : 's'} on this page were not tried.`))
      body.append(el('p', 'muted', 'Each form was sent empty, with odd text, twice, and with a failing server, in hidden copies. Nothing reached your server, so what your server itself checks is not tested.'))
    } catch { h.failed(title) }
  }

  const safety = reading('Who can get in?', 'safety', (r) => {
    const body = d.screen(r.headline)
    if (r.items.length) body.append(items(r.items))
    if (r.doors.length) body.append(el('h3', '', 'Who can use what'), plain(r.doors.slice(0, 25).map((x: any) => [x.what[0].toUpperCase() + x.what.slice(1), x.who])))
    if (r.doors.length > 25) body.append(el('p', 'muted', `and ${r.doors.length - 25} more`))
    for (const u of r.unseen) body.append(el('p', '', u))
    body.append(el('p', 'muted', "It reads the code in this folder and tries nothing on your server, so it can miss things. For an app with payments or people's private data, ask someone who knows security as well."))
  })

  const settings = reading('Settings your app needs', 'settings', (r) => {
    const body = d.screen(r.headline)
    if (!r.settings.length) return void body.append(el('p', '', 'Nothing in your code reads from a .env file.'))
    const ul = el('ul', 'found')
    for (const s of r.settings) {
      const need = s.wrong || (s.state !== 'ok' && !s.optional)
      const li = el('li', need ? 'fix' : s.state === 'ok' ? 'good' : '')
      li.append(el('span', 'state', need ? 'Needs you' : s.state === 'ok' ? 'Fine' : 'Optional'), el('b', '', s.name))
      for (const l of s.lines) li.append(el('span', 'line', l))
      li.append(el('span', 'muted line', s.places.slice(0, 3).map((p: any) => `${p.file}, line ${p.line}`).join('; ')))
      if (s.wrong) li.append(h.copyText('Copy a fix prompt', () => `In my app, the setting ${s.name} can't work the way it is written. ${s.wrong}\nWhere: ${s.places.map((p: any) => `${p.file} line ${p.line}`).join(', ')}\n\nFix only this, with the smallest change. If it is a secret, keep it out of the browser. Then tell me in simple words what you changed and what I have to put in .env.local.`))
      ul.append(li)
    }
    body.append(ul)
    if (r.unused.length) body.append(el('p', 'muted', `In your .env files, but nothing seems to use them: ${r.unused.join(', ')}`))
    body.append(h.copyText('Copy the names', () => r.example), ' ', saveFile('Save .env.example', 'env.example.txt', 'text/plain', () => r.example))
    body.append(el('p', 'muted', 'Your live app needs these too. Type them in where you host it: your .env files stay on this computer. WhatsThis never shows or copies the values.'))
  })

  const money = reading('What could cost you money?', 'money', (r) => {
    const body = d.screen(r.headline)
    if (r.items.length) body.append(items(r.items))
    if (r.services.length) body.append(el('h3', '', 'Services that can send a bill'), plain(r.services.map((s: any) => [s.name, `Grows ${s.grows}. ${s.places[0].file}, line ${s.places[0].line}`])))
    if (r.services.length) body.append(el('p', 'muted', 'Prices change, so look them up at the service. Most let you set a spending limit or a warning: do that before you launch.'))
  })

  const left = reading('What can be thrown away?', 'leftovers', (r) => {
    const body = d.screen(r.headline)
    for (const b of r.blocks) {
      body.append(el('h3', '', b.title))
      const ul = el('ul', 'found')
      for (const l of b.lines.slice(0, 10)) { const li = el('li'); li.append(el('span', 'line', l)); ul.append(li) }
      body.append(ul)
      if (b.lines.length > 10) body.append(el('p', 'muted', `and ${b.lines.length - 10} more`))
    }
    if (!r.blocks.length) return void body.append(el('p', '', 'Every file, function and package that WhatsThis looked at is used.'))
    body.append(h.copyText('Ask your AI to clean up', () => r.prompt), el('p', 'muted', 'Check before you delete: code that is started in an unusual way can look unused.'))
  })

  const TICKS = 'whats-this:tried'
  const totry = reading('Things to try yourself', 'totry', (r) => {
    let done: string[] = []
    try { done = JSON.parse(localStorage.getItem(TICKS) ?? '[]') } catch { /* storage is off */ }
    const body = d.screen('Things to try yourself')
    const says = el('p', 'muted')
    const tell = () => { says.textContent = `${r.list.filter((t: any) => done.includes(t.id)).length} of ${r.list.length} tried` }
    body.append(says)
    let group = ''
    for (const t of r.list) {
      if (t.group !== group) body.append(el('h3', '', (group = t.group)))
      const l = el('label', done.includes(t.id) ? 'try done' : 'try')
      const box = el('input'); box.type = 'checkbox'; box.checked = done.includes(t.id)
      box.addEventListener('change', () => {
        done = box.checked ? [...done, t.id] : done.filter((x) => x !== t.id)
        l.className = box.checked ? 'try done' : 'try'
        try { localStorage.setItem(TICKS, JSON.stringify(done)) } catch { /* storage is off */ }
        tell()
      })
      l.append(box, el('span', '', t.do), el('span', 'muted', `Should happen: ${t.expect}`))
      body.append(l)
    }
    tell()
    body.append(h.copyText('Copy the list for a friend', () => r.markdown), ' ', button('Start over', 'copy', () => { try { localStorage.removeItem(TICKS) } catch { /* storage is off */ } void totry() }))
  })

  const report = reading('Health report', 'health', (r) => {
    const body = d.screen('Your health report is ready')
    body.append(el('p', '', 'One page with what the checks found: launch, doors, settings, costs, leftovers, and the checks you ran in the browser. You can send it to a friend or a developer.'))
    body.append(saveFile('Save the report', `${r.name}-health-report.html`, 'text/html', () => r.html))
    body.append(el('p', 'muted', 'It holds file names and what is wrong, but no code and no values from your .env files. Someone who wants to do harm could use it too, so send it only to people you trust.'))
  })

  const handover = reading('README and notes for your AI', 'handover', (r) => {
    const body = d.screen('README and notes for your AI')
    for (const [title, about, name, text] of [
      ['Notes for your AI', 'Your AI reads a file named AGENTS.md before it starts (Claude Code reads CLAUDE.md). With this in it, it knows your pages and building blocks, and breaks less. Put it in the main folder of your project.', 'AGENTS.md', r.notes],
      ['README', 'What people see first when you share your code. Fill in the parts between [ ].', 'README.md', r.readme],
    ] as const) body.append(el('h3', '', title), el('p', '', about), el('div', 'codebox preview', text), h.copyText('Copy it', () => text), ' ', saveFile(`Save ${name}`, name, 'text/markdown', () => text))
  })

  /** "Ask my AI for a change", and what else would change along. */
  const wishInto = (target: HTMLElement, info: PartLike) => {
    const key = (x: PartLike['location']) => `${x.file}:${x.line}:${x.column}`
    const start = button('Ask my AI for a change', 'plainbtn', async () => {
      target.textContent = ''
      const box = el('div', 'wish')
      const text = el('textarea'); text.rows = 2; text.id = 'wt-wish'; text.placeholder = 'For example: ask "are you sure?" before it deletes'; quiet(text)
      const l = el('label', '', 'What should change?'); l.htmlFor = 'wt-wish'
      const uses = el('div')
      box.append(l, text, uses, ...d.copyFix(() => ({ loc: key(info.location), form: info.form ? key(info.form) : undefined, facts: { kind: info.kind, label: info.label, components: info.components }, problem: text.value.trim(), wish: true }), 'Copy a message for your AI'))
      target.append(box)
      text.focus()
      try { const u = await d.send('uses', { loc: key(info.location) }); for (const line of u.lines) uses.append(el('p', 'muted', line)) } catch { /* only a hint */ }
    })
    target.append(start)
  }

  return { pages, forms, safety, settings, money, left, totry, report, handover, wishInto }
}
