/**
 * The local endpoints the overlay talks to, shared by the Vite plugin and the
 * Next.js wrapper. Every one needs the x-whats-this header, so other websites
 * can't call them from your browser, and only files inside the project are read.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { traceElement, tourLine } from './trace.js'
import { explain, resolveModel, type ExplainOptions, type Resolved } from './explain.js'
import path from 'node:path'
import { saveClick } from './clicks.js'
import { historyFor, lineDiff, type History } from './history.js'
import { fixContext } from './context.js'
import { launchCheck, launchHeadline, launchPrompt } from './audit.js'
import { appMap, mapMarkdown } from './map.js'
import { dataReport, dataText } from './privacy.js'
import { whereIs } from './search.js'
import { describeEdit } from './changes.js'
import { applyEdit, editable } from './edit.js'
import { explainCrash, explainPasted, projectFile } from './crash.js'
import { aboutFile, filesNamed } from './about.js'
import { hiddenText, hide, readHidden } from './hidden.js'
import { packageCheck } from './pkgcheck.js'
import { todoHeadline, todoLine, todoPrompt, whatNext } from './todo.js'
import { safetyCheck, safetyHeadline, changingGets } from './safety.js'
import { envExample, settingLines, settingsHeadline, settingsReport } from './settings.js'
import { moneyHeadline, moneyReport } from './money.js'
import { leftoverBlocks, leftoverHeadline, leftoverPrompt, leftovers } from './leftovers.js'
import { agentNotes, readmeText } from './handover.js'
import { checklistText, thingsToTry } from './checklist.js'
import { healthReport } from './report.js'
import { usesLines, usesOf } from './uses.js'
import { pagesOf } from './project.js'
import { routePattern } from './audit.js'
import { readNote, readPages, savePage, saveNote, type CheckNote, type ErrorNote, type PageCheckNote, type ProblemNote } from './notes.js'

export interface HandlerContext {
  root: () => string
  /** Keys are read here, on your computer, and never sent to the browser. */
  env: () => NodeJS.ProcessEnv
  explain?: ExplainOptions
  /** Keep old versions of your code for Undo. Default: true. */
  undo?: boolean
}

export type EndpointName = 'trace' | 'config' | 'click' | 'tour' | 'explain' | 'status' | 'baseline' | 'report' | 'context' | 'undo' | 'blank' | 'launch' | 'map' | 'where' | 'changes' | 'editable' | 'edit' | 'crash' | 'pagecheck' | 'timeline' | 'data' | 'safety' | 'settings' | 'money' | 'leftovers' | 'handover' | 'totry' | 'health' | 'pages' | 'uses' | 'next' | 'hide' | 'pasted' | 'file' | 'package'
export type Handler = (req: IncomingMessage, res: ServerResponse) => void

const MAX_BODY = 20_000
/** A remembered page has every button on it, so it may be bigger. */
const MAX_PAGE = 600_000
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
const strings = (v: unknown, count: number, n: number) => (Array.isArray(v) ? v.slice(0, count).map((x) => str(x, n)) : [])
const formOf = (body: any) => str(body?.form, 300)
const factsFrom = (body: any) => ({
  kind: str(body?.facts?.kind, 60) || 'a part of the page',
  label: str(body?.facts?.label, 80),
  components: strings(body?.facts?.components, 12, 60),
})

export function createHandlers(ctx: HandlerContext): Record<EndpointName, Handler> {
  const send = (res: ServerResponse, status: number, body?: unknown) => {
    res.statusCode = status
    if (body === undefined) return void res.end()
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }
  const allowed = (req: IncomingMessage, method: string) => req.method === method && req.headers['x-whats-this'] === '1'

  /** Reads a small JSON body from the overlay, then hands it over. */
  const post = (run: (body: any, res: ServerResponse) => void | Promise<void>, max = MAX_BODY): Handler => (req, res) => {
    if (!allowed(req, 'POST')) { req.resume(); req.on('end', () => send(res, 403, { error: 'forbidden' })); return }
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > max) { raw = ''; req.destroy() } })
    req.on('end', async () => {
      let body: any
      try { body = JSON.parse(raw) } catch { return send(res, 400, { error: 'bad request' }) }
      try { await run(body, res) } catch { if (!res.headersSent) send(res, 500, { error: 'failed' }) }
    })
  }

  /** Something to read, worked out from the code. */
  const get = (run: () => unknown): Handler => (req, res) => {
    if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
    let body: unknown
    try { body = run() } catch { return send(res, 500, { error: 'failed' }) }
    send(res, 200, body)
  }

  let resolved: Promise<Resolved> | null = null
  let resolvedAt = 0
  const model = () => {
    // Look again now and then, so starting Ollama later just works.
    if (!resolved || Date.now() - resolvedAt > 30_000) { resolved = resolveModel(ctx.explain, ctx.env()); resolvedAt = Date.now() }
    return resolved
  }

  // Starts with the first page you open, in the one process that serves it.
  const history = (): History | null => (ctx.undo === false ? null : historyFor(ctx.root()).watch())
  const since = (path: string) => { const page = readPages(ctx.root())[path]; return { page, mark: page?.mark ?? 0 } }
  /** What the edits since then changed, for the files behind one part (or all of them). */
  const editText = (mark: number, only?: string[]) => {
    const changes = history()?.changesSince(mark) ?? []
    const mine = only ? changes.filter((c) => only.includes(c.file)) : changes
    // If the edit was somewhere else, that somewhere else is the news.
    const text = (mine.length ? mine : changes).map((c) => `${c.file}\n${lineDiff(c.before, c.after)}`).join('\n\n')
    const lines = text.split('\n')
    return lines.length > 80 ? [...lines.slice(0, 80), '(more changed, left out to stay short)'].join('\n') : text
  }

  return {
    // An empty page. Break check writes the hidden copy of your page into it.
    blank(req, res) {
      req.resume()
      res.setHeader('Content-Type', 'text/html')
      res.end('<!doctype html><title>WhatsThis</title>')
    },
    // What the WhatsThis button shows: is there a remembered page, and was the code edited since?
    status(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const { page, mark } = since(new URL(req.url ?? '', 'http://localhost').searchParams.get('path') ?? '/')
      const h = history()
      if (h) h.scan()
      send(res, 200, {
        undo: !!h && !h.tooBig,
        remembered: page ? { at: page.snapshot.at, parts: page.snapshot.parts.length } : null,
        edits: h ? (page ? h.since(mark) : [h.last()].filter(Boolean)) : [],
        canRedo: h?.lastUndone() ?? null,
      })
    },
    // How the page works now, kept on this computer to compare with later.
    baseline(req, res) {
      if (req.method === 'GET') {
        if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
        const { page } = since(new URL(req.url ?? '', 'http://localhost').searchParams.get('path') ?? '/')
        return send(res, 200, { snapshot: page?.snapshot ?? null })
      }
      post((body, r) => {
        if (typeof body?.snapshot?.path !== 'string' || !Array.isArray(body.snapshot.parts)) return send(r, 400, { error: 'bad request' })
        savePage(ctx.root(), body.snapshot, history()?.mark() ?? 0)
        send(r, 204)
      }, MAX_PAGE)(req, res)
    },
    // The last check, so your coding agent can read it.
    report: post((body, res) => {
      const findings = (Array.isArray(body?.findings) ? body.findings.slice(0, 40) : []).map((f: any) => ({ level: str(f?.level, 10), what: str(f?.what, 160), lines: strings(f?.lines, 8, 300), ...(f?.loc ? { loc: str(f.loc, 300) } : {}) }))
      const path = str(body?.path, 300)
      const { mark } = since(path)
      saveNote<CheckNote>(ctx.root(), 'check', { path, findings, edit: findings.length ? editText(mark) : '', at: new Date().toISOString() })
      send(res, 204)
    }, MAX_PAGE),
    // Token saver: only what an AI needs to fix one thing.
    context: post((body, res) => {
      const loc = str(body?.loc, 300)
      const form = formOf(body)
      const trace = loc ? traceElement(ctx.root(), loc, form) : null
      const { mark } = since(str(body?.path, 300) || '/')
      const problem = {
        problem: str(body?.problem, 2000),
        live: strings(body?.live, 16, 300),
        ...(body?.wish ? { wish: true, uses: (() => { const u = usesOf(ctx.root(), loc); return u && (u.everywhere || u.pages.length > 1 || u.places.length > 1) ? usesLines(u) : [] })() } : {}),
        edit: body?.withEdit ? editText(mark, trace?.files) : '',
      }
      if (!trace && !problem.edit) return send(res, 404, { error: 'not found' })
      const facts = factsFrom(body)
      if (body?.remember && !body?.wish) saveNote<ProblemNote>(ctx.root(), 'problem', { ...problem, loc: trace ? loc : '', ...(form ? { form } : {}), facts, at: new Date().toISOString() })
      send(res, 200, fixContext(ctx.root(), trace, facts, problem))
    }),
    undo: post((body, res) => {
      const h = history()
      if (!h) return send(res, 200, { ok: false, reason: 'Undo is turned off in your settings.' })
      send(res, 200, body?.redo ? h.redo() : body?.back ? h.goBack(str(body.back, 40)) : h.undo(str(body?.rev, 40)))
    }),
    // Is it ready to launch? Reads the code only.
    launch(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const items = launchCheck(ctx.root())
      send(res, 200, { headline: launchHeadline(items), items: items.map((i) => ({ ...i, prompt: launchPrompt(i) })) })
    },
    map(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const map = appMap(ctx.root())
      send(res, 200, { map, markdown: mapMarkdown(map, path.basename(ctx.root())) })
    },
    where: post((body, res) => send(res, 200, { hits: whereIs(ctx.root(), str(body?.query, 200)) })),
    // The last edit, or everything since the page was remembered, in plain words.
    changes(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const h = history()
      if (!h) return send(res, 200, { off: true })
      h.scan()
      send(res, 200, describeEdit(ctx.root(), h.lastChanges()))
    },
    // Every edit that can still be taken back, in plain words.
    timeline(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const h = history()
      send(res, 200, h ? { edits: h.timeline().slice(0, 20).map(({ info, changes }) => ({ ...info, said: describeEdit(ctx.root(), changes) })) } : { off: true })
    },
    data(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const report = dataReport(ctx.root())
      send(res, 200, { report, markdown: dataText(report, path.basename(ctx.root())) })
    },
    // Who can get in? Database rules and server addresses, from the code only.
    safety: get(() => { const r = safetyCheck(ctx.root()); return { headline: safetyHeadline(r), ...r, items: r.items.map((i) => ({ ...i, prompt: launchPrompt(i) })) } }),
    // Names of settings, never their values.
    settings: get(() => { const r = settingsReport(ctx.root()); return { headline: settingsHeadline(r), ...r, settings: r.settings.map((s) => ({ ...s, lines: settingLines(s) })), example: envExample(r) } }),
    money: get(() => { const r = moneyReport(ctx.root()); return { headline: moneyHeadline(r), ...r, items: r.items.map((i) => ({ ...i, prompt: launchPrompt(i) })) } }),
    leftovers: get(() => { const r = leftovers(ctx.root()); return { headline: leftoverHeadline(r), blocks: leftoverBlocks(r), prompt: leftoverPrompt(r) } }),
    handover: get(() => ({ readme: readmeText(ctx.root()), notes: agentNotes(ctx.root()) })),
    totry: get(() => { const list = thingsToTry(ctx.root()); return { list, markdown: checklistText(list, path.basename(ctx.root())) } }),
    health: get(() => ({ html: healthReport(ctx.root()), name: path.basename(ctx.root()) })),
    // Every page there is, and the server addresses that must not be called for a try.
    pages: get(() => { const { kind, pages } = pagesOf(ctx.root()); return { kind, pages: pages.map((p) => ({ ...p, match: routePattern(p.route).source })), hold: changingGets(ctx.root()) } }),
    // The three things that matter most, and what was fixed since the last look.
    next: get(() => { const r = whatNext(ctx.root()); return { headline: todoHeadline(r), line: todoLine(r), ...r, prompt: todoPrompt(r.top), hidden: readHidden(ctx.root()) } }),
    // "Not a problem": writes one line to .whats-this.json, or takes it out again.
    hide: post((body, res) => { const ok = hide(ctx.root(), str(body?.key, 10), str(body?.what, 200), body?.back === true); send(res, ok ? 200 : 400, { ok, text: hiddenText(ctx.root()) }) }),
    pasted: post((body, res) => (str(body?.text, 20_000).trim() ? send(res, 200, explainPasted(ctx.root(), str(body.text, 20_000))) : send(res, 400, { error: 'bad request' })), 60_000),
    file: post((body, res) => { const asked = str(body?.name, 300); send(res, 200, { about: aboutFile(ctx.root(), asked), others: filesNamed(ctx.root(), asked).slice(1) }) }),
    // Only the name goes to npm, and only when you ask.
    package: post(async (body, res) => send(res, 200, await packageCheck(str(body?.name, 300)))),
    uses: post((body, res) => { const u = usesOf(ctx.root(), str(body?.loc, 300)); send(res, u ? 200 : 404, u ? { ...u, lines: usesLines(u) } : { error: 'not found' }) }),
    editable: post((body, res) => send(res, 200, editable(ctx.root(), str(body?.loc, 300), str(body?.shown, 1000)))),
    // Edit in place: writes to one source file, through the Undo history.
    edit: post((body, res) => {
      const opt = (v: unknown, n: number) => (typeof v === 'string' ? str(v, n) : undefined)
      const done = applyEdit(ctx.root(), history(), { loc: str(body?.loc, 300), shown: str(body?.shown, 1000), wasText: opt(body?.wasText, 1000), wasClasses: opt(body?.wasClasses, 1000), text: opt(body?.text, 1001), classes: opt(body?.classes, 1000) })
      send(res, 200, done.ok ? { ...done, rev: history()?.last()?.rev } : done)
    }),
    // A crash or console error, explained.
    crash: post((body, res) => {
      const message = str(body?.message, 2000)
      if (!message) return send(res, 400, { error: 'bad request' })
      const frames = (Array.isArray(body?.frames) ? body.frames.slice(0, 20) : []).map((f: any) => ({ fn: str(f?.fn, 100), file: projectFile(ctx.root(), str(f?.file, 500)), line: Number(f?.line) || 0, column: Number(f?.column) || 0, exact: !!f?.exact }))
      const out = explainCrash(ctx.root(), message, frames)
      saveNote<ErrorNote>(ctx.root(), 'error', { message, frames, path: str(body?.path, 300), at: new Date().toISOString() })
      send(res, 200, out)
    }),
    // What the phone, easy-to-use and "what if" checks found, so your coding agent can read it.
    pagecheck: post((body, res) => {
      const kind = str(body?.kind, 20)
      if (!/^(phone|access|whatif|speed|share|pages|forms)$/.test(kind)) return send(res, 400, { error: 'bad request' })
      const findings = (Array.isArray(body?.findings) ? body.findings.slice(0, 40) : []).map((f: any) => ({ level: str(f?.level, 10), what: str(f?.what, 200), lines: strings(f?.lines, 6, 300), ...(f?.loc ? { loc: str(f.loc, 300) } : {}) }))
      const old = readNote<PageCheckNote>(ctx.root(), 'pagechecks') ?? {}
      saveNote<PageCheckNote>(ctx.root(), 'pagechecks', { ...old, [kind]: { path: str(body?.path, 300), findings, at: new Date().toISOString() } })
      send(res, 204)
    }, MAX_PAGE),
    trace(req, res) {
      if (!allowed(req, 'GET')) return send(res, 403, { error: 'forbidden' })
      const query = new URL(req.url ?? '', 'http://localhost').searchParams
      const result = traceElement(ctx.root(), query.get('loc') ?? '', query.get('form'))
      if (!result) return send(res, 404, { error: 'not found' })
      send(res, 200, result)
    },
    // Which way explanations are made. Never includes the key.
    async config(req, res) {
      if (req.headers['x-whats-this'] !== '1') return send(res, 403)
      const { mode, provider, model: name, sendsCode, label } = await model()
      send(res, 200, { mode, provider, model: name, sendsCode, label })
    },
    // Remembers the last clicks so your coding agent can ask about them (npx whats-this mcp).
    click: post((body, res) => {
      const loc = str(body?.loc, 300)
      if (!traceElement(ctx.root(), loc)) return send(res, 404)
      const form = formOf(body)
      saveClick(ctx.root(), { loc, ...(form && traceElement(ctx.root(), form) ? { form } : {}), facts: factsFrom(body), live: strings(body?.live, 12, 200), at: new Date().toISOString() })
      send(res, 204)
    }),
    // One line for each interactive part of the page, for the page tour.
    tour: post((body, res) => {
      if (!Array.isArray(body?.locs)) return send(res, 400, {})
      const lines: Record<string, string> = {}
      for (const loc of body.locs.slice(0, 40)) if (typeof loc === 'string') { const l = tourLine(ctx.root(), loc.slice(0, 300), str(body.forms?.[loc], 300)); if (l) lines[loc] = l }
      send(res, 200, { lines })
    }),
    explain: post(async (body, res) => {
      const trace = traceElement(ctx.root(), str(body?.loc, 300), formOf(body))
      if (!trace) return send(res, 404, { error: 'not found' })
      send(res, 200, await explain(ctx.root(), await model(), factsFrom(body), trace, strings(body?.live, 12, 200), str(body?.lang, 10)))
    }),
  }
}
