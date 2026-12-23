import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import type { Browser, Page } from 'playwright-core'
import { hasBrowser, launch } from './browser'

const PORT = 5193
let server: ViteDevServer
let browser: Browser

describe.skipIf(!hasBrowser)('a realistic AI-built shop in real Chromium', () => {
  beforeAll(async () => {
    server = await createServer({ configFile: 'test/fixtures/shop/vite.config.ts', cacheDir: 'node_modules/.vite-e2e-shop', logLevel: 'silent', server: { port: PORT, host: '127.0.0.1', strictPort: true } })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close() })

  const problems: string[] = []
  const open = async (path = '/') => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
    // React prints a warning when a component gets a prop it can't use. Tagging components must not cause any.
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && /data-wt-loc|Invalid prop|Unknown prop/.test(m.text()))) problems.push(`${m.type()}: ${m.text()}`) })
    await page.goto(`http://127.0.0.1:${PORT}${path}`)
    await page.waitForSelector('main')
    return page
  }
  const altClick = async (page: Page, selector: string) => {
    const box = (await (await page.$(selector))!.boundingBox())!
    await page.keyboard.down('Alt')
    await page.mouse.click(box.x + 5, box.y + 5)
    await page.keyboard.up('Alt')
    await page.waitForFunction(() => {
      const root = document.querySelector('whats-this-overlay')!.shadowRoot!
      // Wait for both the steps and the explanation to arrive.
      return root.querySelector('.card h2') && !root.querySelector('.steps')!.textContent!.startsWith('Reading') && root.querySelector('.footer')!.textContent!.includes('Explained by')
    })
  }
  const card = (page: Page) => page.evaluate(() => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.card') as HTMLElement).innerText)

  it('"Add to cart" (a ui/button) points to ProductCard and follows the cart hook', async () => {
    const page = await open()
    await altClick(page, 'button.add')
    const text = await card(page)
    expect(text).toContain('This is a button that says "Add to cart"')
    expect(text).toMatch(/Its code is in ProductCard\.tsx, line \d+\./)
    expect(text).toContain('It runs "addItem", code that other parts of your app share.')
    expect(text).toContain('addItem (CartContext.tsx, line 16)') // file and line in the small print
    expect(text).toContain("That saves \"cart\" in this browser's storage.")
    expect(text).toContain('It is drawn by the Button part of your app, which sits inside ProductCard, inside Home')
    expect(await page.textContent('.cart-link')).toBe('Cart (0)') // looking didn't add anything
    await page.close()
  }, 30_000)

  it('the submit button inside the sign-up modal explains the form', async () => {
    const page = await open()
    await page.click('button.open-signup')
    await page.waitForSelector('button.signup')
    await altClick(page, 'button.signup')
    const text = await card(page)
    expect(text).toContain('When you click it, it sends the form:')
    expect(text).toContain('It sends data to a server: POST /api/signup')
    expect(text).toContain('It goes to your server at /api/signup.')
    await page.close()
  }, 30_000)

  it('a router link and the cart page work too, and "Do it for real" shows the screen change', async () => {
    const page = await open()
    await altClick(page, 'a.cart-link')
    expect(await card(page)).toContain('It takes you to another page: /cart')
    await page.keyboard.press('Escape')
    await altClick(page, 'button.add')
    await page.evaluate(() => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run') as HTMLButtonElement).click())
    await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.run')!.textContent === 'Do it again', null, { timeout: 10_000 })
    const results = await page.evaluate(() => (document.querySelector('whats-this-overlay')!.shadowRoot!.querySelector('.results') as HTMLElement).innerText)
    expect(results).toMatch(/The screen changed in/)
    expect(results).toContain('a link (Home.tsx')
    expect(await page.textContent('.cart-link')).toBe('Cart (1)')
    await page.close()
  }, 30_000)

  it('the page tour numbers each part on the page and does not cover them', async () => {
    const page = await open()
    await page.keyboard.press('Alt+Shift+KeyW')
    await page.waitForFunction(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelectorAll('.mark').length > 0)
    const layout = await page.evaluate(() => {
      const root = document.querySelector('whats-this-overlay')!.shadowRoot!
      const panel = root.querySelector('.tour')!.getBoundingClientRect()
      const marks = [...root.querySelectorAll('.mark')].map((m) => ({ n: m.textContent, r: m.getBoundingClientRect() }))
      const parts = ['a.cart-link', 'button.open-signup', 'button.add', 'button.wish'].map((sel) => document.querySelector(sel)!.getBoundingClientRect())
      const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      return {
        count: marks.length,
        labels: marks.map((m) => m.n),
        markNearPart: marks.every((m, i) => Math.abs(m.r.left + 9 - parts[i].left) < 12 && Math.abs(m.r.top + 9 - parts[i].top) < 12),
        panelCoversAPart: parts.some((p) => overlaps(p, panel)),
      }
    })
    expect(layout).toEqual({ count: 4, labels: ['1', '2', '3', '4'], markNearPart: true, panelCoversAPart: false })
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => document.querySelector('whats-this-overlay')!.shadowRoot!.querySelectorAll('.mark').length)).toBe(0)
    await page.close()
  }, 30_000)

  it('caused no React warnings or page errors', () => {
    expect(problems, problems.join('\n')).toEqual([])
  })
})
