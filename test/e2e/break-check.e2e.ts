import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import type { Browser, Page } from 'playwright-core'
import whatsThis from '../../src/vite'
import { launch } from './browser'

// The demo shop, copied so that edits never touch the real files.
const root = path.resolve('test/.tmp-demo')
const cart = path.join(root, 'src/cart.ts')
const app = path.join(root, 'src/App.tsx')
const URL = 'http://127.0.0.1:5195/'
let server: ViteDevServer
let browser: Browser
/** Everything that really reached the pretend server and could change something. */
const writes: string[] = []

const inBox = (page: Page, sel: string) => page.locator(`whats-this-overlay ${sel}`)
const press = (page: Page, name: string) => inBox(page, '.panel').getByRole('button', { name, exact: true }).click()
const heading = (page: Page, text: string | RegExp) => inBox(page, '.panel h2').filter({ hasText: text }).waitFor({ timeout: 25_000 })
  .catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await inBox(page, '.panel').innerText()}`) })
const aiEdit = () => execFileSync('node', ['demo/ai-edit.mjs'], { env: { ...process.env, DEMO_CART: cart } })

describe('Break check, Token saver and Undo in real Chromium', () => {
  beforeAll(async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.cpSync('demo', root, { recursive: true, filter: (f) => !f.includes('node_modules') })
    server = await createServer({
      configFile: false, root, cacheDir: 'node_modules/.vite-e2e-break', logLevel: 'silent',
      plugins: [whatsThis({ hint: false }), react(), {
        name: 'shop', configureServer(s) {
          s.middlewares.use('/api/orders', (req, res) => {
            if (req.method !== 'GET') writes.push(req.method!)
            res.setHeader('Content-Type', 'application/json'); res.end('{"count":1}')
          })
        },
      }],
      server: { port: 5195, host: '127.0.0.1', strictPort: true },
    })
    await server.listen()
    browser = await launch()
  }, 60_000)
  afterAll(async () => { await browser?.close(); await server?.close(); fs.rmSync(root, { recursive: true, force: true }) })

  it('finds what the AI broke, writes a small prompt, and takes the edit back, without touching anything real', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) })
    const page = await ctx.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(URL)
    await page.getByText('Orders so far: 1').waitFor()
    await page.evaluate(() => localStorage.setItem('mine', 'keep me'))
    const historyBefore = await page.evaluate(() => history.length)
    const original = fs.readFileSync(cart, 'utf8')

    await inBox(page, '.launch').click()
    await press(page, 'Remember how it works now')
    await heading(page, 'Ready for your next change')
    expect(await inBox(page, '.panel').innerText()).toContain('knows how 4 things on this page worked')

    aiEdit()
    expect(fs.readFileSync(cart, 'utf8')).not.toBe(original)
    await inBox(page, '.launch.alert').waitFor({ timeout: 15_000 })
    if (!(await inBox(page, '.panel').isVisible())) await inBox(page, '.launch').click()
    await press(page, 'See what broke')
    await heading(page, /stopped working/)
    const found = await inBox(page, '.found').innerText()
    console.log(await inBox(page, '.panel').innerText())
    expect(found).toContain('A button that says "Place order"')
    expect(found).toContain('It now sends total = null instead of 30.')
    if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/break-check.png` })

    await inBox(page, '.found li.broke').filter({ hasText: 'Place order' }).getByRole('button', { name: 'Copy a small fix prompt' }).click()
    await inBox(page, '.found .muted').filter({ hasText: 'tokens' }).waitFor()
    const prompt = await page.evaluate(() => navigator.clipboard.readText())
    expect(prompt).toContain('-  return cart.reduce((sum, item) => sum + item.price * item.qty, 0)')
    expect(prompt).toContain('"Place order"')

    await press(page, 'Undo the last edit')
    await heading(page, 'All 4 parts still work the same')
    expect(fs.readFileSync(cart, 'utf8')).toBe(original)
    await press(page, 'Put the edit back')
    await heading(page, /stopped working/)
    await press(page, 'Undo the last edit')
    await heading(page, 'All 4 parts still work the same')

    // It pressed "Place order" and "Delete all orders" many times over. None of that was real.
    expect(writes).toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('mine'))).toBe('keep me')
    expect(await page.evaluate(() => history.length)).toBe(historyBefore)
    expect(await page.locator('iframe').count()).toBe(0)
    expect(page.url()).toBe(URL)
    await ctx.close()
  }, 120_000)

  it('writes a small message for the part you tap, with what happens when it is pressed', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL.slice(0, -1) })
    const page = await ctx.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(URL)
    await page.locator('button.pay').click({ modifiers: ['Alt'] })
    await inBox(page, '.wrong').getByRole('button', { name: "Something's wrong with this" }).click()
    await inBox(page, '.wrong textarea').fill('The total is wrong')
    await inBox(page, '.wrong').getByRole('button', { name: 'Copy a message for your AI' }).click()
    await inBox(page, '.wrong .muted').filter({ hasText: 'tokens' }).waitFor()
    if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/token-saver.png` })
    const text = await page.evaluate(() => navigator.clipboard.readText())
    console.log(text, '\n>>', await inBox(page, '.wrong .muted').innerText())
    expect(text).toContain('Problem: The total is wrong')
    expect(text).toContain('It tries to send POST /api/orders with items = 1, total = 30 (held back by WhatsThis, not sent)')
    expect(text).toContain('export function cartTotal')
    expect(writes).toEqual([])
    await ctx.close()
  }, 60_000)
})
