/**
 * The dev-only part of withWhatsThis(): tags your code as Next.js compiles it,
 * and serves the overlay and its endpoints from a small server on this computer
 * that only the Next.js dev server passes requests to.
 */
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import type { ExplainOptions } from './explain.js'
import { EARLY_SCRIPT } from './crashwatch.js'
import { createHandlers, type EndpointName } from './server.js'
import { readEnvFiles } from './env.js'
import { NEXT_BASE } from './next-tag.js'

interface Options { hint?: boolean; components?: boolean; explain?: ExplainOptions; root?: string; undo?: boolean; checkAllow?: string[] }

export function nextVersion(root: string): [number, number] {
  try {
    const { version } = createRequire(path.join(root, 'package.json'))('next/package.json')
    const [major, minor] = version.split('.').map(Number)
    return [major, minor]
  } catch {
    return [16, 0]
  }
}

/** Your own machine or network, like Vite allows. Stops a website from posing as your dev server. */
export function hostAllowed(host: string | undefined, extra: string[] = []): boolean {
  if (!host) return false
  let name: string
  try { name = new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, '') } catch { return false }
  if (name === 'localhost' || name.endsWith('.localhost') || net.isIP(name)) return true
  return extra.some((e) => (/^\*\*?\./.test(e) ? name.endsWith(e.replace(/^\*+/, '')) : name === e))
}

const CLIENT_FILES = new Set(['overlay.js', 'recorder.js', 'loc.js', 'check.js', 'compare.js', 'panel.js', 'tools.js', 'access.js', 'phone.js', 'whatif.js', 'crashwatch.js', 'i18n.js', 'speed.js', 'share.js', 'words.js', 'more.js', 'start.js', 'finder.js', 'pagecheck.js', 'forms.js'])

const clientScript = (settings: unknown) => `import { mountOverlay } from './overlay.js'
// Wait until React has taken over the page, so it never finds something it didn't draw.
${EARLY_SCRIPT}
const ready = () => document.body && Object.keys(document.body.firstElementChild ?? {}).concat(Object.keys(document.body)).some((k) => k.startsWith('__react'))
const started = Date.now()
const mount = () => {
  if (!ready() && Date.now() - started < 10000) return setTimeout(mount, 50)
  const { host } = mountOverlay(${JSON.stringify(settings)})
  // Next.js replaces the whole page when it shows an error screen. Come back after that.
  new MutationObserver(() => { if (!host.isConnected) document.documentElement.appendChild(host) }).observe(document, { childList: true, subtree: false })
  new MutationObserver(() => { if (!host.isConnected) document.documentElement.appendChild(host) }).observe(document.documentElement, { childList: true })
}
// Break check opens hidden copies of the page. WhatsThis stays out of those.
if (!window.__whatsthisCopy) mount()
`

// Next.js reads the config more than once in the same process. One server is enough.
const servers: Map<string, Promise<number>> = ((globalThis as any)[Symbol.for('whats-this.next')] ??= new Map())

export function startServer(root: string, options: Options, allowedHosts: string[] = []): Promise<number> {
  const running = servers.get(root)
  if (running) return running
  const handlers = createHandlers({ root: () => root, env: () => ({ ...readEnvFiles(root), ...process.env }), explain: options.explain, undo: options.undo })
  const url = (name: string) => `${NEXT_BASE}/${name}`
  const settings = {
    root, hint: options.hint !== false, ignorePrefix: ['/_next/', '/__nextjs'],
    traceUrl: url('trace'), configUrl: url('config'), explainUrl: url('explain'), clickUrl: url('click'), tourUrl: url('tour'), toolsUrl: NEXT_BASE, checkAllow: options.checkAllow,
  }
  const server = http.createServer((req, res) => {
    const stop = (status: number) => { req.resume(); res.statusCode = status; res.end() }
    // Only the Next.js dev server should be asking, on behalf of a page on this computer.
    if (req.headers.host !== `127.0.0.1:${(server.address() as AddressInfo).port}`) return stop(403)
    if (!hostAllowed(String(req.headers['x-forwarded-host'] ?? '').split(',')[0].trim(), allowedHosts)) return stop(403)
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (!pathname.startsWith(NEXT_BASE + '/')) return stop(404)
    const name = pathname.slice(NEXT_BASE.length + 1).replace(/\/$/, '')
    if (Object.hasOwn(handlers, name)) return handlers[name as EndpointName](req, res)
    const script = name === 'client.js' ? clientScript(settings) : CLIENT_FILES.has(name) ? fs.readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8') : null
    if (script === null) return stop(404)
    res.setHeader('Content-Type', 'text/javascript')
    res.setHeader('Cache-Control', 'no-store')
    res.end(script)
  })
  const port = new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
  server.unref()
  servers.set(root, port)
  return port
}

/** Our rule runs next to any rule you already have for the same files. */
function addRules(rules: Record<string, any> = {}, rule: any, canStack: boolean): Record<string, any> {
  const out = { ...rules }
  for (const glob of ['*.tsx', '*.jsx', '*.js']) {
    const own = out[glob]
    if (!own) out[glob] = rule
    else if (canStack) out[glob] = [rule, ...(Array.isArray(own) ? own : [own])]
    // Older versions take one rule per kind of file, and yours comes first.
  }
  return out
}

export async function devConfig(user: any, options: Options): Promise<any> {
  const root = path.resolve(options.root ?? process.cwd())
  const port = await startServer(root, options, user.allowedDevOrigins)
  const [major, minor] = nextVersion(root)
  const loaderOptions = { root, components: options.components !== false }
  const config = { ...user }

  config.webpack = (webpackConfig: any, ctx: any) => {
    webpackConfig.module.rules.push({
      test: /\.([jt]sx|js)$/, exclude: /node_modules/, enforce: 'pre',
      use: [{ loader: fileURLToPath(new URL('./next-loader.cjs', import.meta.url)), options: loaderOptions }],
    })
    return user.webpack ? user.webpack(webpackConfig, ctx) : webpackConfig
  }

  // Next.js 16 stops with its own message when an app has webpack settings but none for
  // Turbopack. Adding ours would hide that, so leave it alone.
  const nextWillStop = process.env.TURBOPACK === 'auto' && user.webpack && !user.turbopack
  if (major < 15) {
    // The early Turbopack in Next.js 14 can't read TypeScript after another tool has touched it.
    if (process.env.TURBOPACK) console.warn(`WhatsThis is off: with Next.js ${major} it needs "next dev" without --turbo.`)
  } else if (!nextWillStop) {
    const loaders = [{ loader: 'whats-this/next-loader', options: loaderOptions }]
    if (major >= 16) config.turbopack = { ...user.turbopack, rules: addRules(user.turbopack?.rules, { condition: { not: 'foreign' }, loaders }, true) }
    else if (minor >= 3) config.turbopack = { ...user.turbopack, rules: addRules(user.turbopack?.rules, { loaders }, false) }
    else config.experimental = { ...user.experimental, turbo: { ...user.experimental?.turbo, rules: addRules(user.experimental?.turbo?.rules, { loaders }, false) } }
  }

  config.rewrites = async () => {
    const own = (await user.rewrites?.()) ?? []
    const lists = Array.isArray(own) ? { beforeFiles: [], afterFiles: own, fallback: [] } : own
    const ours = { source: `${NEXT_BASE}/:path*`, destination: `http://127.0.0.1:${port}${NEXT_BASE}/:path*`, basePath: false, ...(user.i18n ? { locale: false } : {}) }
    return { ...lists, beforeFiles: [ours, ...(lists.beforeFiles ?? [])] }
  }
  // A model on your own computer can take longer than the usual 30 seconds.
  config.experimental = { ...config.experimental, proxyTimeout: Math.max(user.experimental?.proxyTimeout ?? 0, 120_000) }
  return config
}
