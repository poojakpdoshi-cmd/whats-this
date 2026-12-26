import { loadEnv, type Plugin } from 'vite'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tagJsx, DEFAULT_ATTRIBUTE } from './tag.js'
import { EARLY_SCRIPT } from './crashwatch.js'
import type { ExplainOptions } from './explain.js'
import { createHandlers } from './server.js'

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
  /** Keep old versions of your code on this computer, for Undo. Default: true */
  undo?: boolean
  /** Break check: paths that only read although they use POST, like ['/api/search']. */
  checkAllow?: string[]
}

const OVERLAY_ID = '/@whats-this/overlay'
const RESOLVED_OVERLAY_ID = '\0whats-this-overlay'
const BASE_PATH = '/__whatsthis'
export const TRACE_PATH = `${BASE_PATH}/trace`
export const CONFIG_PATH = `${BASE_PATH}/config`
export const EXPLAIN_PATH = `${BASE_PATH}/explain`
export const CLICK_PATH = `${BASE_PATH}/click`
export const TOUR_PATH = `${BASE_PATH}/tour`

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
      // Local-only endpoints the overlay calls to learn what runs behind a click.
      const handlers = createHandlers({ root: () => root, env: () => env, explain: options.explain, undo: options.undo })
      for (const [name, handler] of Object.entries(handlers)) server.middlewares.use(`${BASE_PATH}/${name}`, handler)
    },
    resolveId(id) {
      if (id === OVERLAY_ID) return RESOLVED_OVERLAY_ID
    },
    load(id) {
      if (id !== RESOLVED_OVERLAY_ID) return
      const settings = JSON.stringify({ root, attribute, hint: options.hint !== false, traceUrl: TRACE_PATH, configUrl: CONFIG_PATH, explainUrl: EXPLAIN_PATH, clickUrl: CLICK_PATH, tourUrl: TOUR_PATH, toolsUrl: BASE_PATH, checkAllow: options.checkAllow })
      return `import { mountOverlay } from ${JSON.stringify('/@fs/' + overlayModulePath().replace(/^\//, ''))}
if (!window.__whatsthisCopy) {
  const overlay = mountOverlay(${settings})
  if (import.meta.hot) {
    import.meta.hot.on('vite:error', ({ err }) => overlay.problem(err.message, [{ fn: '', file: err.loc?.file ?? err.id ?? '', line: err.loc?.line ?? 0, column: 0, exact: !!err.loc?.line }]))
    import.meta.hot.on('vite:beforeUpdate', () => overlay.clearProblems())
  }
}
`
    },
    transformIndexHtml() {
      if (options.overlay === false) return
      return [
        { tag: 'script', children: EARLY_SCRIPT, injectTo: 'head-prepend' },
        { tag: 'script', attrs: { type: 'module', src: OVERLAY_ID }, injectTo: 'body' },
      ]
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
