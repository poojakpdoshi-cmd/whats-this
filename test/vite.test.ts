import { describe, it, expect } from 'vitest'
import { createServer, build } from 'vite'
import { fileURLToPath } from 'node:url'
import whatsThis from '../src/vite'

const root = fileURLToPath(new URL('../example', import.meta.url))

// Test servers reuse ports, so an old kept-alive connection can be closed under us: try once more.
const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
  try { return await globalThis.fetch(url, init) } catch { return globalThis.fetch(url, init) }
}

describe('Vite plugin', () => {
  it('only runs on the dev server', () => {
    expect(whatsThis().apply).toBe('serve')
    expect(whatsThis().enforce).toBe('pre')
  })

  it('tags the example app when served', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] } })
    try {
      const out = await server.transformRequest('/src/App.tsx')
      expect(out?.code).toContain('"data-wt-loc": "src/App.tsx:20:5"')
      expect(out?.code).toContain('"data-wt-loc": "src/App.tsx:30:7"')
    } finally {
      await server.close()
    }
  }, 30_000)

  it('adds the overlay to the page and serves it', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] } })
    try {
      const html = await server.transformIndexHtml('/index.html', '<html><body><div id="root"></div></body></html>')
      expect(html).toContain('<script type="module" src="/@whats-this/overlay"></script>')
      const entry = await server.transformRequest('/@whats-this/overlay')
      expect(entry?.code).toContain('mountOverlay')
      expect(entry?.code).toContain(JSON.stringify(root).slice(1, -1))
      const overlayPath = /from ["']([^"']+overlay\.ts)["']/.exec(entry!.code)![1]
      const overlay = await server.transformRequest(overlayPath)
      expect(overlay?.code).toContain('whats-this-overlay')
    } finally {
      await server.close()
    }
  }, 30_000)

  it('answers trace requests from the overlay only', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const url = (loc: string) => `${base}/__whatsthis/trace?loc=${encodeURIComponent(loc)}`
      expect((await fetch(url('src/App.tsx:20:5'))).status).toBe(403)
      const ok = await fetch(url('src/App.tsx:20:5'), { headers: { 'x-whats-this': '1' } })
      expect(ok.status).toBe(200)
      const body = await ok.json()
      expect(body.files).toEqual(['src/App.tsx', 'src/api/orders.ts'])
      expect(body.handlers[0].steps.at(-1).text).toBe('That sends data to a server: POST /api/orders')
      expect((await fetch(url('../../etc/passwd:1:1'), { headers: { 'x-whats-this': '1' } })).status).toBe(404)
    } finally {
      await server.close()
    }
  }, 30_000)

  it('explains with no model when none is set up, and never shows the key', async () => {
    const server = await createServer({
      root, logLevel: 'silent', configFile: false,
      plugins: [whatsThis({ explain: { mode: 'off' } })],
      server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] },
    })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const h = { 'x-whats-this': '1', 'Content-Type': 'application/json' }
      const cfg = await (await fetch(`${base}/__whatsthis/config`, { headers: h })).json()
      expect(cfg).toEqual({ mode: 'none', provider: null, model: null, sendsCode: false, label: 'no model (facts only)' })
      const body = JSON.stringify({ loc: 'src/App.tsx:20:5', facts: { kind: 'a button', label: 'Pay', components: ['App', 'PayButton'] } })
      expect((await fetch(`${base}/__whatsthis/explain`, { method: 'POST', body })).status).toBe(403)
      const ex = await (await fetch(`${base}/__whatsthis/explain`, { method: 'POST', headers: h, body })).json()
      expect(ex.by).toBe('WhatsThis, from your code (no AI model)')
      expect(ex.couldBreak[0]).toMatch(/tap it again/)
    } finally {
      await server.close()
    }
  }, 30_000)

  it('keeps your key on the server', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-never-show-this-1234567890'
    const server = await createServer({ root, logLevel: 'silent', configFile: false, plugins: [whatsThis()], server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const text = await (await fetch(`${base}/__whatsthis/config`, { headers: { 'x-whats-this': '1' } })).text()
      expect(JSON.parse(text)).toMatchObject({ mode: 'key', sendsCode: true })
      expect(text).not.toContain('never-show-this')
      const overlay = await server.transformRequest('/@whats-this/overlay')
      expect(overlay!.code).not.toContain('never-show-this')
    } finally {
      delete process.env.ANTHROPIC_API_KEY
      await server.close()
    }
  }, 30_000)

  it('remembers clicks for coding agents, and reads keys from .env.local', async () => {
    const { readClicks, clicksFile } = await import('../src/clicks')
    const fsm = await import('node:fs')
    fsm.rmSync(clicksFile(root), { force: true })
    fsm.writeFileSync(`${root}/.env.local`, 'OPENAI_API_KEY=from-env-local-file\n')
    const server = await createServer({ root, logLevel: 'silent', configFile: false, plugins: [whatsThis()], server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const h = { 'x-whats-this': '1', 'Content-Type': 'application/json' }
      const cfg = await (await fetch(`${base}/__whatsthis/config`, { headers: h })).json()
      expect(cfg).toMatchObject({ mode: 'key', provider: 'openai', sendsCode: true })
      const body = JSON.stringify({ loc: 'src/App.tsx:20:5', facts: { kind: 'a button', label: 'Pay', components: ['App'] } })
      expect((await fetch(`${base}/__whatsthis/click`, { method: 'POST', body })).status).toBe(403)
      expect((await fetch(`${base}/__whatsthis/click`, { method: 'POST', headers: h, body })).status).toBe(204)
      expect((await fetch(`${base}/__whatsthis/click`, { method: 'POST', headers: h, body: JSON.stringify({ loc: '../x.tsx:1:1' }) })).status).toBe(404)
      expect(readClicks(root)[0]).toMatchObject({ loc: 'src/App.tsx:20:5', facts: { label: 'Pay' } })
    } finally {
      fsm.rmSync(`${root}/.env.local`, { force: true })
      fsm.rmSync(clicksFile(root), { force: true })
      await server.close()
    }
  }, 30_000)

  it('the demo app has a pretend server that saves orders', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const res = await fetch(`${base}/api/orders`, { method: 'POST', body: '{"total":140}' })
      expect(res.status).toBe(201)
      expect(await res.json()).toEqual({ id: 'order-1', orders: 1 })
    } finally {
      await server.close()
    }
  }, 30_000)

  it('answers the page tour for many parts at once', async () => {
    const server = await createServer({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', server: { port: 0, host: '127.0.0.1' }, optimizeDeps: { noDiscovery: true, include: [] } })
    await server.listen()
    try {
      const base = server.resolvedUrls!.local[0].replace(/\/$/, '')
      const res = await fetch(`${base}/__whatsthis/tour`, { method: 'POST', headers: { 'x-whats-this': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ locs: ['src/App.tsx:20:5', 'src/App.tsx:31:9', '../../etc/passwd:1:1'] }) })
      expect(await res.json()).toEqual({ lines: {
        'src/App.tsx:20:5': 'When you click it, it sends data to a server: POST /api/orders',
        'src/App.tsx:31:9': 'Nothing runs when you use it.',
      } })
    } finally {
      await server.close()
    }
  }, 30_000)

  it('can turn the overlay off', async () => {
    const plugin: any = whatsThis({ overlay: false })
    expect(plugin.transformIndexHtml()).toBeUndefined()
  })

  it('leaves production builds untouched', async () => {
    const result: any = await build({ root, configFile: `${root}/vite.config.ts`, logLevel: 'silent', build: { write: false } })
    const js = result.output.filter((o: any) => o.type === 'chunk').map((o: any) => o.code).join('')
    expect(js).toContain('Checkout')
    expect(js).not.toContain('data-wt-loc')
    const html = result.output.find((o: any) => o.fileName === 'index.html').source
    expect(html).not.toContain('whats-this')
  }, 60_000)
})
