import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser'
import { buildNext, installNextApp, removeNextApp, startNext, type NextApp, type Running } from './next-app'

const BASE = '/_next/static/__whatsthis'
let browser: Browser
beforeAll(async () => { browser = await launch() }, 60_000)
afterAll(async () => { await browser?.close() })

const open = async (url: string, problems: string[]) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  // React and Next.js report hydration trouble and unknown props here. The tags must cause none.
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()} ${m.location().url}`) })
  await page.goto(url)
  await page.waitForSelector('whats-this-overlay', { state: 'attached', timeout: 30_000 })
  return page
}
const inCard = (page: Page, selector: string) => page.evaluate((s) => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector(s) as HTMLElement)?.innerText ?? '', selector)
const altClick = async (page: Page, selector: string) => {
  const box = (await (await page.waitForSelector(selector))!.boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.click(box.x + 5, box.y + 5)
  await page.keyboard.up('Alt')
  await page.waitForFunction(() => {
    const root = document.querySelector('whats-this-overlay')!.shadowRoot!
    return root.querySelector('.card h2') && !root.querySelector('.steps')!.textContent!.startsWith('Reading') && root.querySelector('.footer')!.textContent!.includes('Explained by')
  }, null, { timeout: 20_000 })
  return inCard(page, '.card')
}
const doItForReal = async (page: Page) => {
  await page.evaluate(() => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run') as HTMLButtonElement).click())
  await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run')!.textContent === 'Do it again', null, { timeout: 20_000 })
  return inCard(page, '.results')
}

describe('Next.js 16 in real Chromium', () => {
  let app: NextApp
  beforeAll(() => { app = installNextApp() }, 180_000)
  afterAll(() => removeNextApp(app))

  describe.each([['Turbopack', 4310, ['dev']], ['webpack', 4311, ['dev', '--webpack']]] as const)('with %s', (_name, port, args) => {
    let next: Running
    const problems: string[] = []
    beforeAll(async () => { next = await startNext(app, port, [...args]) }, 90_000)
    afterAll(async () => { await next?.stop() })

    it('a heading made on the server says where it comes from', async () => {
      const page = await open(next.url, problems)
      const text = await altClick(page, 'h1.title')
      expect(text).toContain('This is a heading that says "Fresh bread"')
      expect(text).toMatch(/Its code is in app\/page\.tsx, line \d+\./)
      expect(text).toContain('It is drawn by the Home part of your app, which sits inside RootLayout.')
      expect(text).toContain('Your server makes this part before the page reaches your browser.')
      await page.close()
    }, 60_000)

    it('a button that calls a server action is followed onto the server, and really works', async () => {
      const page = await open(next.url, problems)
      const text = await altClick(page, 'button.rye')
      expect(text).toContain('It runs "likeProduct" on your server.')
      expect(text).toContain('Your server adds a new row to the "like" table in your database.')
      expect(text).toContain('It changes a number shown on the page ("likes").')
      expect(text).toContain('inside ProductCard, inside Home, inside RootLayout')
      expect(await page.textContent('button.rye')).toBe('Like (0)') // looking changed nothing
      const results = await doItForReal(page)
      expect(results).toContain('Your app talked to a server once:')
      expect(results).toContain('A function on your server (a "server action")')
      expect(await page.textContent('button.rye')).toMatch(/Like \([1-9]\)/)
      await page.close()
    }, 60_000)

    it('a submit button in its own file explains the form it sends', async () => {
      const page = await open(next.url, problems)
      const text = await altClick(page, 'button.subscribe')
      expect(text).toContain('When you click it, it sends the form:')
      expect(text).toContain(`Your app sends what's in it to your server, which runs "subscribe".`)
      expect(text).toContain('Your server adds a new row to the "subscriber" table in your database.')
      expect(text).toContain('Your server takes you to another page: /thanks')
      expect(text).toContain('the whole page is replaced by an error screen')
      expect(text).not.toContain('You can tap it again') // useFormStatus turns the button off
      expect(await doItForReal(page)).toContain('The page address changed to /thanks.')
      await page.close()
    }, 60_000)

    it('a call to your own API is followed into its route file, then to the next page', async () => {
      const page = await open(`${next.url}/checkout`, problems)
      const text = await altClick(page, 'button.pay')
      expect(text).toContain('It sends data to a server: POST /api/orders')
      expect(text).toContain('Your server answers that with the code in app/api/orders/route.ts.')
      expect(text).toContain('Your server adds a new row to the "order" table in your database.')
      expect(text).toContain('It takes you to another page: /thanks')
      expect(text).toContain('It is drawn by the Checkout part of your app, which sits inside RootLayout.')
      const results = await doItForReal(page)
      expect(results).toContain('• POST /api/orders: the server said it was saved (201)')
      expect(await page.textContent('h1.thanks')).toBe('Thank you') // moved on without a full reload
      await page.close()
    }, 60_000)

    it('the page tour covers links, buttons and the form', async () => {
      const page = await open(next.url, problems)
      await page.keyboard.press('Alt+Shift+KeyW')
      await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.tour')!.textContent!.includes('/products/'))
      const tour = await inCard(page, '.tour')
      expect(tour).toContain('it takes you to another page: /checkout')
      expect(tour).toContain('When you submit it, your server adds a new row to the "subscriber" table')
      expect(tour).toContain('When you click it, it sends the form and your server adds a new row')
      await page.close()
    }, 60_000)

    it('works on Pages Router pages too', async () => {
      const page = await open(`${next.url}/legacy`, problems)
      const text = await altClick(page, 'button.send')
      expect(text).toContain('Its code is in legacy.tsx')
      expect(text).toContain('It is drawn by the Legacy part of your app.')
      expect(text).toContain('Your server answers that with the code in pages/api/feedback.ts.')
      expect(await doItForReal(page)).toContain('• POST /api/feedback: the server answered OK (200)')
      await page.close()
    }, 60_000)

    it('keeps the same protections as with Vite', async () => {
      const ask = (loc: string, headers: Record<string, string> = { 'x-whats-this': '1' }) => fetch(`${next.url}${BASE}/trace?loc=${encodeURIComponent(loc)}`, { headers })
      const line = fs.readFileSync(path.join(app.dir, 'app/checkout/page.tsx'), 'utf8').split('\n').findIndex((l) => l.includes('className="pay"')) + 1
      expect((await ask(`app/checkout/page.tsx:${line}:7`)).status).toBe(200)
      expect((await ask(`app/checkout/page.tsx:${line}:7`, {})).status).toBe(403)
      for (const bad of ['../../etc/passwd:1:1', '/etc/hosts.ts:1:1', 'node_modules/next/index.js:1:1', '.env.local:1:1']) expect((await ask(bad)).status, bad).toBe(404)
      const post = (name: string, headers: Record<string, string>) => fetch(`${next.url}${BASE}/${name}`, { method: 'POST', headers, body: '{}' })
      for (const name of ['explain', 'click', 'tour']) expect((await post(name, {})).status, name).toBe(403)
      expect((await fetch(`${next.url}${BASE}/config`)).status).toBe(403)
      expect((await fetch(`${next.url}${BASE}/../../../next.config.ts`)).status).toBe(404)
      expect((await fetch(`${next.url}${BASE}/server.js`)).status).toBe(404) // only the overlay's own three files
      // A website that points its own name at your computer is turned away.
      const status = (host: string) => new Promise<number>((resolve, reject) => http.get({ port, host: 'localhost', path: `${BASE}/config`, headers: { host, 'x-whats-this': '1' } }, (r) => { r.resume(); resolve(r.statusCode!) }).on('error', reject))
      expect(await status(`localhost:${port}`)).toBe(200)
      expect(await status('evil.example')).toBe(403)
      expect((await ask(`app/checkout/page.tsx:${line}:7`, { 'x-whats-this': '1', origin: 'https://evil.example' })).status).toBe(403)
    }, 60_000)

    it('leaves the app itself alone: its own rewrites and login check still work', async () => {
      expect(await (await fetch(`${next.url}/help`)).text()).toContain('Thank you')
      expect((await fetch(next.url)).headers.get('x-checked')).toBe('1')
    }, 60_000)

    it('caused no React warnings, hydration trouble or page errors', () => {
      expect(problems, problems.join('\n')).toEqual([])
      expect(next.log()).not.toMatch(/⨯|Hydration/)
    })
  })

  it('leaves no trace in next build, and next start does not serve it', async () => {
    buildNext(app)
    const found: string[] = []
    const look = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) { if (!['cache', 'dev', 'node_modules'].includes(e.name)) look(p) }
        else if (/data-wt-loc|__whatsthis|whats-this-overlay/.test(fs.readFileSync(p, 'utf8'))) found.push(path.relative(app.dir, p))
      }
    }
    look(path.join(app.dir, '.next'))
    expect(found).toEqual([])
    const next = await startNext(app, 4312, ['start'])
    try {
      const html = await (await fetch(next.url)).text()
      expect(html).toContain('Fresh bread')
      expect(html).not.toMatch(/data-wt-loc|whatsthis/)
      for (const name of ['client.js', 'config']) expect((await fetch(`${next.url}${BASE}/${name}`, { headers: { 'x-whats-this': '1' } })).status).toBe(404)
    } finally { await next.stop() }
  }, 180_000)
})

// Older versions people still have: the basics, on the way `next dev` runs there by default.
describe.each([['15', 4315, ['next@15.5.31']], ['14', 4314, ['next@14', 'react@18', 'react-dom@18']]] as const)('Next.js %s in real Chromium', (major, port, packages) => {
  let app: NextApp
  let next: Running
  beforeAll(async () => { app = installNextApp([...packages]); next = await startNext(app, port, ['dev']) }, 180_000)
  afterAll(async () => { await next?.stop(); removeNextApp(app) })

  it('explains App Router and Pages Router buttons without any React warnings', async () => {
    expect(app.version.split('.')[0]).toBe(major)
    const problems: string[] = []
    let page = await open(next.url, problems)
    expect(await altClick(page, 'button.rye')).toContain('Your server adds a new row to the "like" table in your database.')
    expect(await doItForReal(page)).toContain('A function on your server (a "server action")')
    await page.close()
    page = await open(`${next.url}/legacy`, problems)
    expect(await altClick(page, 'button.send')).toContain('Your server answers that with the code in pages/api/feedback.ts.')
    await page.close()
    expect(problems, problems.join('\n')).toEqual([])
  }, 90_000)
})
