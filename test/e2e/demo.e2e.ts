import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import type { Browser, Page } from 'playwright-core'
import { hasBrowser, launch } from './browser'

const PORT = 5191
const URL = `http://127.0.0.1:${PORT}/`
let server: ViteDevServer
let browser: Browser

describe.skipIf(!hasBrowser)('the demo app in real Chromium', () => {
  // Each test app gets its own Vite cache. Sharing one let two copies of React load
  // ("Cannot read properties of null (reading 'useState')"), which only test runs can hit.
  beforeAll(async () => {
    server = await createServer({ configFile: 'example/vite.config.ts', cacheDir: 'node_modules/.vite-e2e-demo', logLevel: 'silent', server: { port: PORT, host: '127.0.0.1', strictPort: true } })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close() })

  const open = async (viewport = { width: 1280, height: 800 }, colorScheme: 'light' | 'dark' = 'light') => {
    const ctx = await browser.newContext({ viewport, colorScheme })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${PORT}` })
    const page = await ctx.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(`${e.message}\n${e.stack ?? ''}`))
    page.on('console', (m) => { if (/vite|optimiz|reload/i.test(m.text())) errors.push(`console: ${m.text()}`) })
    await page.goto(URL)
    await page.waitForSelector('button.pay')
    return { page, errors, close: () => ctx.close() }
  }
  const altClick = async (page: Page, selector: string) => {
    const box = (await (await page.$(selector))!.boundingBox())!
    await page.keyboard.down('Alt')
    await page.mouse.move(box.x + 5, box.y + 5)
    await page.mouse.click(box.x + 5, box.y + 5)
    await page.keyboard.up('Alt')
  }
  const shadow = (page: Page, js: string) => page.evaluate(`(() => { const root = document.querySelector('whats-this-overlay').shadowRoot; return ${js} })()`)
  const orders = (page: Page) => page.evaluate(() => fetch('/api/orders').then((r) => r.json()).then((j) => j.orders))

  it('Alt + click opens a card that fits on screen, in a sensible order, without paying', async () => {
    const { page, errors, close } = await open()
    const before = await orders(page)
    await altClick(page, 'button.pay')
    await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelectorAll('.steps li').length > 0)
    await page.waitForFunction(() => !!document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.plain h3'))
    expect(await orders(page)).toBe(before) // looking is not paying
    const card = await shadow(page, `(() => { const r = root.querySelector('.card').getBoundingClientRect(); const t = root.querySelector('.card h2').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right, titleTop: t.top } })()`) as any
    expect(card.top).toBeGreaterThanOrEqual(0)
    expect(card.bottom).toBeLessThanOrEqual(800)
    expect(card.titleTop).toBeGreaterThanOrEqual(card.top)
    const order = await shadow(page, `[...root.querySelectorAll('.card h2, .card h3, .card .details')].map((n) => n.className === 'details' ? 'details' : n.textContent)`)
    expect(order).toEqual(['This is a button that says "Pay now (Rs 140)"', 'When you click it:', 'Where the data goes:', 'What could break:', 'details'])
    expect(await shadow(page, `root.querySelector('.plain').innerText`)).toContain('It goes to your server at /api/orders.')
    expect(await shadow(page, `root.querySelector('.hint')`)).toBeNull() // the tip doesn't cover the card
    expect(errors.filter((e) => !e.startsWith('console: [vite] connect')), errors.join('\n')).toEqual([])
    await close()
  }, 30_000)

  it('"Do it for real" works more than once and shows the real answer', async () => {
    const { page, close } = await open()
    const before = await orders(page)
    await altClick(page, 'button.pay')
    await page.waitForFunction(() => !!document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run'))
    for (const n of [1, 2]) {
      await shadow(page, `root.querySelector('.run').click()`)
      await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run')!.textContent === 'Do it again', null, { timeout: 10_000 })
      expect(await orders(page)).toBe(before + n)
    }
    const results = await shadow(page, `root.querySelector('.results').innerText`)
    expect(results).toMatch(/POST \/api\/orders: the server said it was saved \(201\)/)
    expect(results).toContain('The screen changed in one place: a button (App.tsx, line 20).')
    await close()
  }, 30_000)

  it('copies a fix prompt, closes with Esc and gives focus back', async () => {
    const { page, close } = await open()
    await page.focus('button.pay')
    await altClick(page, 'button.pay')
    await page.waitForFunction(() => !!document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.copy'))
    await shadow(page, `root.querySelector('.copy').click()`)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Problem: You can tap it again')
    await page.keyboard.press('Escape')
    expect(await shadow(page, `root.querySelector('.card').style.display`)).toBe('none')
    expect(await page.evaluate(() => document.activeElement?.className)).toBe('pay')
    await close()
  }, 30_000)

  it('the page tour lists what you can use', async () => {
    const { page, close } = await open()
    await page.keyboard.press('Alt+Shift+KeyW')
    await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.tour-line')!.textContent!.includes('server'))
    expect(await shadow(page, `root.querySelector('.tour').innerText`)).toContain('When you click it, it sends data to a server: POST /api/orders')
    await close()
  }, 30_000)

  it('fits a phone screen and follows dark mode', async () => {
    const { page, close } = await open({ width: 390, height: 844 }, 'dark')
    await altClick(page, 'button.pay')
    await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelectorAll('.steps li').length > 0)
    const look = await shadow(page, `(() => { const c = root.querySelector('.card'); const r = c.getBoundingClientRect(); return { left: r.left, right: r.right, bg: getComputedStyle(c).backgroundColor } })()`) as any
    expect(look.left).toBeGreaterThanOrEqual(0)
    expect(look.right).toBeLessThanOrEqual(390)
    expect(look.bg).toBe('rgb(22, 27, 34)')
    await close()
  }, 30_000)
})
