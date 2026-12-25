/**
 * The local endpoints the overlay talks to, shared by the Vite plugin and the
 * Next.js wrapper. Every one needs the x-whats-this header, so other websites
 * can't call them from your browser, and only files inside the project are read.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { traceElement, tourLine } from './trace.js'
import { explain, resolveModel, type ExplainOptions, type Resolved } from './explain.js'
import { saveClick } from './clicks.js'
import { historyFor, lineDiff, type History } from './history.js'
import { fixContext } from './context.js'
import { readPages, savePage, saveNote, type CheckNote, type ProblemNote } from './notes.js'

export interface HandlerContext {
  root: () => string
  /** Keys are read here, on your computer, and never sent to the browser. */
  env: () => NodeJS.ProcessEnv
  explain?: ExplainOptions
  /** Keep old versions of your code for Undo. Default: true. */
  undo?: boolean
}

export type EndpointName = 'trace' | 'config' | 'click' | 'tour' | 'explain' | 'status' | 'baseline' | 'report' | 'context' | 'undo' | 'blank'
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
        edit: body?.withEdit ? editText(mark, trace?.files) : '',
      }
      if (!trace && !problem.edit) return send(res, 404, { error: 'not found' })
      const facts = factsFrom(body)
      if (body?.remember) saveNote<ProblemNote>(ctx.root(), 'problem', { ...problem, loc: trace ? loc : '', ...(form ? { form } : {}), facts, at: new Date().toISOString() })
      send(res, 200, fixContext(ctx.root(), trace, facts, problem))
    }),
    undo: post((body, res) => {
      const h = history()
      if (!h) return send(res, 200, { ok: false, reason: 'Undo is turned off in your settings.' })
      send(res, 200, body?.redo ? h.redo() : h.undo(str(body?.rev, 40)))
    }),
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
      send(res, 200, await explain(ctx.root(), await model(), factsFrom(body), trace, strings(body?.live, 12, 200)))
    }),
  }
}
