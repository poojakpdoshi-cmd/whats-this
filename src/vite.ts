import { loadEnv, type Plugin } from 'vite'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tagJsx, DEFAULT_ATTRIBUTE } from './tag.js'
import { traceElement, tourLine } from './trace.js'
import { explain, resolveModel, type ExplainOptions, type Resolved } from './explain.js'
import { saveClick } from './clicks.js'

export interface WhatsThisOptions {
  /** Attribute name written on each element. Default: data-wt-loc */
  attribute?: string
  /** Add the Alt + click overlay to the page. Default: true */
  overlay?: boolean
  /** Show the one-time "hold Alt and click" hint. Default: true */
  hint?: boolean
  /** Also tag components like <Button>, so clicks land on the line where you used them. Default: true */
  components?: boolean
  /** How explanations are made: your key, a local model, or none. Default: auto. */
  explain?: ExplainOptions
}

const OVERLAY_ID = '/@whats-this/overlay'
const RESOLVED_OVERLAY_ID = '\0whats-this-overlay'
export const TRACE_PATH = '/__whatsthis/trace'
export const CONFIG_PATH = '/__whatsthis/config'
export const EXPLAIN_PATH = '/__whatsthis/explain'
export const CLICK_PATH = '/__whatsthis/click'
export const TOUR_PATH = '/__whatsthis/tour'

/** Path to overlay.ts when running from source, overlay.js when installed from npm. */
function overlayModulePath(): string {
  const js = fileURLToPath(new URL('./overlay.js', import.meta.url))
  if (existsSync(js)) return js
  return fileURLToPath(new URL('./overlay.ts', import.meta.url))
}

/**
 * WhatsThis Vite plugin. Dev server only: production builds are untouched.
 *
 *   import whatsThis from 'whats-this/vite'
 *   export default { plugins: [whatsThis(), react()] }
 */
export default function whatsThis(options: WhatsThisOptions = {}): Plugin {
  let root = process.cwd()
  // Keys in .env / .env.local are read here on the dev server, never sent to the browser.
  let env: NodeJS.ProcessEnv = process.env
  const attribute = options.attribute ?? DEFAULT_ATTRIBUTE
  return {
    name: 'whats-this',
    enforce: 'pre',
    apply: 'serve',
    configResolved(config) {
      root = config.root
      env = { ...loadEnv(config.mode, config.envDir || config.root, ''), ...process.env }
    },
    configureServer(server) {
      // Local-only endpoint the overlay calls to learn what runs behind a click.
      // The custom header means other websites can't read it from your browser.
      server.middlewares.use(TRACE_PATH, (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(JSON.stringify(body))
        }
        if (req.method !== 'GET' || req.headers['x-whats-this'] !== '1') return send(403, { error: 'forbidden' })
        const loc = new URL(req.url ?? '', 'http://localhost').searchParams.get('loc') ?? ''
        const result = traceElement(root, loc)
        if (!result) return send(404, { error: 'not found' })
        send(200, result)
      })

      // Which way explanations are made. Never includes the key.
      let resolved: Promise<Resolved> | null = null
      let resolvedAt = 0
      const model = () => {
        // Look again now and then, so starting Ollama later just works.
        if (!resolved || Date.now() - resolvedAt > 30_000) { resolved = resolveModel(options.explain, env); resolvedAt = Date.now() }
        return resolved
      }
      server.middlewares.use(CONFIG_PATH, async (req, res) => {
        if (req.headers['x-whats-this'] !== '1') { res.statusCode = 403; return res.end() }
        const { mode, provider, model: name, sendsCode, label } = await model()
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ mode, provider, model: name, sendsCode, label }))
      })
      // Remembers the last clicks so your coding agent can ask about them (npx whats-this mcp).
      server.middlewares.use(CLICK_PATH, (req, res) => {
        if (req.method !== 'POST' || req.headers['x-whats-this'] !== '1') { req.resume(); return req.on('end', () => { res.statusCode = 403; res.end() }) }
        let raw = ''
        req.on('data', (c) => { raw += c; if (raw.length > 20_000) { raw = ''; req.destroy() } })
        req.on('end', () => {
          try {
            const body = JSON.parse(raw)
            const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
            const loc = str(body?.loc, 300)
            if (!traceElement(root, loc)) { res.statusCode = 404; return res.end() }
            saveClick(root, {
              loc,
              facts: {
                kind: str(body?.facts?.kind, 60) || 'a part of the page',
                label: str(body?.facts?.label, 80),
                components: Array.isArray(body?.facts?.components) ? body.facts.components.slice(0, 12).map((c: unknown) => str(c, 60)) : [],
              },
              live: Array.isArray(body?.live) ? body.live.slice(0, 12).map((l: unknown) => str(l, 200)) : [],
              at: new Date().toISOString(),
            })
            res.statusCode = 204; res.end()
          } catch { res.statusCode = 400; res.end() }
        })
      })
      // One line for each interactive part of the page, for the page tour.
      server.middlewares.use(TOUR_PATH, (req, res) => {
        if (req.method !== 'POST' || req.headers['x-whats-this'] !== '1') { req.resume(); return req.on('end', () => { res.statusCode = 403; res.end() }) }
        let raw = ''
        req.on('data', (c) => { raw += c; if (raw.length > 20_000) { raw = ''; req.destroy() } })
        req.on('end', () => {
          let locs: unknown
          try { locs = JSON.parse(raw)?.locs } catch { /* bad JSON */ }
          res.setHeader('Content-Type', 'application/json')
          if (!Array.isArray(locs)) { res.statusCode = 400; return res.end('{}') }
          const lines: Record<string, string> = {}
          for (const loc of locs.slice(0, 40)) if (typeof loc === 'string') { const l = tourLine(root, loc.slice(0, 300)); if (l) lines[loc] = l }
          res.end(JSON.stringify({ lines }))
        })
      })
      server.middlewares.use(EXPLAIN_PATH, (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (req.method !== 'POST' || req.headers['x-whats-this'] !== '1') { req.resume(); return req.on('end', () => send(403, { error: 'forbidden' })) }
        let raw = ''
        req.on('data', (c) => { raw += c; if (raw.length > 20_000) { raw = ''; req.destroy() } })
        req.on('end', async () => {
          let body: any
          try { body = JSON.parse(raw) } catch { return send(400, { error: 'bad request' }) }
          const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
          const facts = {
            kind: str(body?.facts?.kind, 60) || 'a part of the page',
            label: str(body?.facts?.label, 80),
            components: Array.isArray(body?.facts?.components) ? body.facts.components.slice(0, 12).map((c: unknown) => str(c, 60)) : [],
          }
          const live = Array.isArray(body?.live) ? body.live.slice(0, 12).map((l: unknown) => str(l, 200)) : []
          const trace = traceElement(root, str(body?.loc, 300))
          if (!trace) return send(404, { error: 'not found' })
          send(200, await explain(root, await model(), facts, trace, live))
        })
      })
    },
    resolveId(id) {
      if (id === OVERLAY_ID) return RESOLVED_OVERLAY_ID
    },
    load(id) {
      if (id !== RESOLVED_OVERLAY_ID) return
      const settings = JSON.stringify({ root, attribute, hint: options.hint !== false, traceUrl: TRACE_PATH, configUrl: CONFIG_PATH, explainUrl: EXPLAIN_PATH, clickUrl: CLICK_PATH, tourUrl: TOUR_PATH })
      return `import { mountOverlay } from ${JSON.stringify('/@fs/' + overlayModulePath().replace(/^\//, ''))}\nmountOverlay(${settings})\n`
    },
    transformIndexHtml() {
      if (options.overlay === false) return
      return [{ tag: 'script', attrs: { type: 'module', src: OVERLAY_ID }, injectTo: 'body' }]
    },
    transform(code, id) {
      const result = tagJsx(code, id, { root, attribute, components: options.components })
      if (!result) return null
      return { code: result.code, map: result.map }
    },
  }
}

export { whatsThis, tagJsx }
export { parseLoc, DEFAULT_ATTRIBUTE } from './tag.js'
export { traceElement, tourLine } from './trace.js'
export { explain, resolveModel, factsOnly } from './explain.js'
export type { ExplainOptions, Explanation, ModelConfig } from './explain.js'
export type { TraceResult, TraceStep, HandlerTrace } from './trace.js'
export type { SourceLocation } from './tag.js'
