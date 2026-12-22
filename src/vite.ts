import type { Plugin } from 'vite'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tagJsx, DEFAULT_ATTRIBUTE } from './tag.js'
import { traceElement } from './trace.js'

export interface WhatsThisOptions {
  /** Attribute name written on each element. Default: data-wt-loc */
  attribute?: string
  /** Add the Alt + click overlay to the page. Default: true */
  overlay?: boolean
  /** Show the one-time "hold Alt and click" hint. Default: true */
  hint?: boolean
}

const OVERLAY_ID = '/@whats-this/overlay'
const RESOLVED_OVERLAY_ID = '\0whats-this-overlay'
export const TRACE_PATH = '/__whatsthis/trace'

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
  const attribute = options.attribute ?? DEFAULT_ATTRIBUTE
  return {
    name: 'whats-this',
    enforce: 'pre',
    apply: 'serve',
    configResolved(config) {
      root = config.root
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
    },
    resolveId(id) {
      if (id === OVERLAY_ID) return RESOLVED_OVERLAY_ID
    },
    load(id) {
      if (id !== RESOLVED_OVERLAY_ID) return
      const settings = JSON.stringify({ root, attribute, hint: options.hint !== false, traceUrl: TRACE_PATH })
      return `import { mountOverlay } from ${JSON.stringify('/@fs/' + overlayModulePath().replace(/^\//, ''))}\nmountOverlay(${settings})\n`
    },
    transformIndexHtml() {
      if (options.overlay === false) return
      return [{ tag: 'script', attrs: { type: 'module', src: OVERLAY_ID }, injectTo: 'body' }]
    },
    transform(code, id) {
      const result = tagJsx(code, id, { root, attribute })
      if (!result) return null
      return { code: result.code, map: result.map }
    },
  }
}

export { whatsThis, tagJsx }
export { parseLoc, DEFAULT_ATTRIBUTE } from './tag.js'
export { traceElement } from './trace.js'
export type { TraceResult, TraceStep, HandlerTrace } from './trace.js'
export type { SourceLocation } from './tag.js'
