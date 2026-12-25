import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import type { Browser } from 'playwright-core'
import whatsThis from '../../src/vite'
import { launch } from './browser'

// An app where every button does something you would not want done for real.
const APP = `
import { useEffect, useState } from 'react'
const db = () => new Promise((ok) => { const r = indexedDB.open('mine', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result) })
export function App() {
  const [said, setSaid] = useState('')
  const [draft, setDraft] = useState('')
  useEffect(() => { fetch('/api/opened', { method: 'POST' }) }, [])
  const xhr = () => { const x = new XMLHttpRequest(); x.open('PUT', '/api/xhr'); x.onload = () => setSaid('xhr ' + x.status + ' ' + JSON.parse(x.responseText).ok); x.send('{"a":1}') }
  return <main>
    <button onClick={() => fetch('/api/items/1', { method: 'DELETE' }).then((r) => r.json()).then((d) => setSaid('deleted ' + d.ok))}>Delete</button>
    <button onClick={xhr}>Xhr</button>
    <button onClick={() => navigator.sendBeacon('/api/beacon', 'x')}>Beacon</button>
    <button onClick={() => { if (confirm('Really?')) fetch('/api/wipe', { method: 'POST' }) }}>Wipe</button>
    <button onClick={() => { localStorage.clear(); sessionStorage.mine = 'gone'; document.cookie = 'mine=gone' }}>Forget</button>
    <button onClick={async () => { const d = await db(); d.transaction('s', 'readwrite').objectStore('s').put('gone', 'k') }}>Store</button>
    <button onClick={() => { location.href = '/away?left=1' }}>Leave</button>
    <button onClick={() => window.open('/away?tab=1')}>Tab</button>
    <button onClick={() => { history.pushState({}, '', '/next') ; setSaid('moved') }}>Route</button>
    <button onClick={() => navigator.clipboard.writeText('gone')}>Copy</button>
    <button onClick={() => { throw new Error('kaput') }}>Throw</button>
    <button onClick={() => fetch('/api/logout')}>Log out</button>
    <a href="/away?link=1">Link</a>
    <a href="mailto:a@example.com">Mail</a>
    <form action="/api/native" method="post" onSubmit={(e) => e.stopPropagation()}><input name="who" required /><button>Send natively</button></form>
    <form onSubmit={(e) => { e.preventDefault(); fetch('/api/form', { method: 'POST', body: JSON.stringify({ draft }) }).then(() => setSaid('sent ' + draft)) }}><input type="email" required value={draft} onChange={(e) => setDraft(e.target.value)} /><button>Send by React</button></form>
    <p>{said}</p>
  </main>
}`
const root = path.resolve('test/.tmp-unsafe')
let server: ViteDevServer
let browser: Browser
const arrived: string[] = []

describe('the hidden copy cannot do anything real', () => {
  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(`${root}/src`, { recursive: true })
    fs.writeFileSync(`${root}/src/App.tsx`, APP)
    fs.writeFileSync(`${root}/src/main.tsx`, "import { createRoot } from 'react-dom/client'\nimport { App } from './App'\ncreateRoot(document.getElementById('root')).render(<App />)\n")
    fs.writeFileSync(`${root}/index.html`, '<!doctype html><html><head><link rel="icon" href="data:," /></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>')
    server = await createServer({
      configFile: false, root, cacheDir: 'node_modules/.vite-e2e-unsafe', logLevel: 'silent',
      plugins: [{ name: 'log', configureServer(s) { s.middlewares.use((req, res, next) => { if (/^\/(api|away)/.test(req.url!)) { arrived.push(`${req.method} ${req.url}`); res.setHeader('Content-Type', 'application/json'); return void res.end('{"ok":true}') } next() }) } }, whatsThis({ hint: false }), react()],
      server: { port: 5196, host: '127.0.0.1', strictPort: true },
    })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close(); fs.rmSync(root, { recursive: true, force: true }) })

  it('presses everything, sees what it would do, and nothing arrives', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:5196' })
    const page = await ctx.newPage()
    page.setDefaultTimeout(8000)
    const dialogs: string[] = []
    page.on('dialog', (d) => { dialogs.push(d.message()); void d.dismiss() })
    await page.goto('http://127.0.0.1:5196/')
    await page.getByRole('button', { name: 'Delete' }).waitFor()
    await page.evaluate(async () => {
      localStorage.setItem('mine', 'keep'); sessionStorage.setItem('mine', 'keep'); document.cookie = 'mine=keep'
      await navigator.clipboard.writeText('keep')
      await new Promise<void>((ok) => { const r = indexedDB.open('mine', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => { const t = r.result.transaction('s', 'readwrite'); t.objectStore('s').put('keep', 'k'); t.oncomplete = () => { r.result.close(); ok() } } })
    })
    await page.waitForTimeout(300)
    expect(arrived.splice(0)).toEqual(expect.arrayContaining(['POST /api/opened'])) // that was you, opening the page
    const pages = ctx.pages().length

    await page.locator('whats-this-overlay .launch').click()
    await page.locator('whats-this-overlay .panel').getByRole('button', { name: 'Remember how it works now' }).click()
    await page.locator('whats-this-overlay .panel h2').filter({ hasText: 'Ready for your next change' }).waitFor({ timeout: 45_000 })

    expect(arrived).toEqual([])
    expect(dialogs).toEqual([])
    expect(ctx.pages().length).toBe(pages)
    expect(page.url()).toBe('http://127.0.0.1:5196/')
    expect(await page.evaluate(async () => [
      localStorage.getItem('mine'), sessionStorage.getItem('mine'), document.cookie, await navigator.clipboard.readText(),
      await new Promise((ok) => { const r = indexedDB.open('mine', 1); r.onsuccess = () => { const g = r.result.transaction('s').objectStore('s').get('k'); g.onsuccess = () => ok(g.result) } }),
    ])).toEqual(['keep', 'keep', 'mine=keep', 'keep', 'keep'])

    const { snapshot } = JSON.parse(await page.evaluate(() => fetch('/__whatsthis/baseline?path=/', { headers: { 'x-whats-this': '1' } }).then((r) => r.text())))
    const did = Object.fromEntries(snapshot.parts.map((p: any) => [`${p.kind}:${p.label}`, { calls: p.calls.map((c: any) => `${c.method} ${c.url}${c.held ? ' held' : ''}`), goes: p.goes, other: p.other, shows: p.shows, errors: p.errors }]))
    if (process.env.WT_DEBUG) console.log(JSON.stringify(did, null, 1))
    const btn = (name: string) => did[`a button:${name}`]
    expect(btn('Delete')).toMatchObject({ calls: ['DELETE /api/items/1 held'], shows: ['deleted true'] })
    expect(btn('Xhr')).toMatchObject({ calls: ['PUT /api/xhr held'], shows: ['xhr 200 true'] })
    expect(btn('Beacon').calls).toEqual(['POST /api/beacon held'])
    expect(btn('Wipe')).toMatchObject({ calls: ['POST /api/wipe held'], other: ['it asks "Really?"'] })
    expect(btn('Forget').other).toEqual(expect.arrayContaining(['it saves "mine" in the browser', 'it saves the cookie "mine"']))
    expect(btn('Store').other).toEqual(['it changes data saved on this device'])
    expect(btn('Leave').goes).toEqual(['/away'])
    expect(btn('Tab').other).toEqual(['it opens /away?tab=… in a new tab'])
    expect(btn('Route')).toMatchObject({ goes: ['/next'], shows: ['moved'] })
    expect(btn('Copy').other).toEqual(['it copies something'])
    expect(btn('Throw').errors).toEqual(['kaput'])
    expect(btn('Log out').calls).toEqual(['GET /api/logout held'])
    expect(did['a link:Link'].goes).toEqual(['/away'])
    expect(btn('Send natively').other).toEqual(['it sends the form to /api/native'])
    expect(btn('Send by React')).toMatchObject({ calls: ['POST /api/form held'], shows: ['sent test@example.com'] })
    await ctx.close()
  }, 80_000)
})
