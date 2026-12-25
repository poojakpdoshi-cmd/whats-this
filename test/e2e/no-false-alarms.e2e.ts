import fs from 'node:fs'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer } from 'vite'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser'

// Apps nobody edited must come back clean, or people stop trusting the red lines.
const panel = (page: Page, sel = '') => page.locator(`whats-this-overlay .panel ${sel}`)

describe('Break check on apps that did not change', () => {
  let browser: Browser
  beforeAll(async () => { browser = await launch() }, 60_000)
  afterAll(async () => { await browser?.close() })

  it.each([['shop', 5197, '/'], ['shop', 5198, '/cart'], ['radix', 5199, '/']] as const)('%s on port %i%s has nothing to report', async (name, port, where) => {
    // What an earlier run remembered would change the first button's words.
    fs.rmSync(`test/fixtures/${name}/node_modules/.cache/whats-this`, { recursive: true, force: true })
    const server = await createServer({ configFile: `test/fixtures/${name}/vite.config.ts`, cacheDir: `node_modules/.vite-e2e-calm-${port}`, logLevel: 'silent', server: { port, host: '127.0.0.1', strictPort: true } })
    await server.listen()
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(10_000)
    try {
      await page.goto(`http://127.0.0.1:${port}${where}`)
      await page.waitForSelector('whats-this-overlay', { state: 'attached' })
      await page.locator('whats-this-overlay .launch').click()
      await panel(page).getByRole('button', { name: 'Remember how it works now' }).click()
      await panel(page, 'h2').filter({ hasText: 'Ready for your next change' }).waitFor({ timeout: 25_000 })
      const { snapshot } = await page.evaluate(() => fetch(`/__whatsthis/baseline?path=${location.pathname}`, { headers: { 'x-whats-this': '1' } }).then((r) => r.json())) as any
      if (process.env.WT_DEBUG) console.log(name, where, JSON.stringify(snapshot.parts.map((p: any) => [p.kind, p.label, p.shows, p.goes, p.calls.length, p.other, p.errors])))
      expect(snapshot.parts.length).toBeGreaterThan(0)
      expect(snapshot.parts.flatMap((p: any) => p.errors)).toEqual([])
      await panel(page).getByRole('button', { name: 'Check anyway' }).click()
      await panel(page, 'h2').filter({ hasText: 'still work the same' }).waitFor({ timeout: 25_000 })
        .catch(async (e) => { throw new Error(`${e.message}\n${await panel(page).innerText()}`) })
    } finally { await page.close(); await server.close() }
  }, 70_000)
})
