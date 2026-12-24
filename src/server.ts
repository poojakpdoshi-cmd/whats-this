/**
 * The local endpoints the overlay talks to, shared by the Vite plugin and the
 * Next.js wrapper. Every one needs the x-whats-this header, so other websites
 * can't call them from your browser, and only files inside the project are read.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { traceElement, tourLine } from './trace.js'
import { explain, resolveModel, type ExplainOptions, type Resolved } from './explain.js'
import { saveClick } from './clicks.js'

export interface HandlerContext {
  root: () => string
  /** Keys are read here, on your computer, and never sent to the browser. */
  env: () => NodeJS.ProcessEnv
  explain?: ExplainOptions
}

export type EndpointName = 'trace' | 'config' | 'click' | 'tour' | 'explain'
export type Handler = (req: IncomingMessage, res: ServerResponse) => void

const MAX_BODY = 20_000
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
  const post = (run: (body: any, res: ServerResponse) => void | Promise<void>): Handler => (req, res) => {
    if (!allowed(req, 'POST')) { req.resume(); req.on('end', () => send(res, 403, { error: 'forbidden' })); return }
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > MAX_BODY) { raw = ''; req.destroy() } })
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

  return {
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
