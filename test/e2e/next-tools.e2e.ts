import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { launch } from './browser'
import { installNextApp, removeNextApp, startNext, type NextApp, type Running } from './next-app'

const ui = (page: Page, sel: string) => page.locator(`whats-this-overlay ${sel}`)
const heading = (page: Page, text: string | RegExp) => ui(page, '.panel h2').filter({ hasText: text }).waitFor({ timeout: 60_000 })
  .catch(async (e) => { throw new Error(`${e.message}\nThe panel says:\n${await ui(page, '.panel').innerText()}`) })

describe.each([['16', 4330, []], ['14', 4331, ['next@14', 'react@18', 'react-dom@18']]] as const)('the tools on Next.js %s', (major, port, packages) => {
  let browser: Browser, app: NextApp, next: Running
  beforeAll(async () => { app = installNextApp([...packages]); [next, browser] = await Promise.all([startNext(app, port, ['dev']), launch()]) }, 180_000)
  afterAll(async () => { await browser?.close(); await next?.stop(); removeNextApp(app) })

  const open = async (where: string) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    page.setDefaultTimeout(15_000)
    await page.goto(next.url + where)
    await page.waitForSelector('whats-this-overlay', { state: 'attached', timeout: 30_000 })
    return page
  }
  const altClick = (page: Page, sel: string) => page.locator(sel).first().click({ modifiers: ['Alt'] })

  it('explains getServerSideProps', async () => {
    expect(app.version.split('.')[0]).toBe(major)
    const page = await open('/report')
    await altClick(page, 'h1.count')
    await ui(page, '.steps').getByText('Every time someone opens this page').waitFor()
    const steps = await ui(page, '.steps').innerText()
    expect(steps).toContain('Your server gets the page ready first, with "getServerSideProps".')
    expect(steps).toContain('Your server reads rows from the "order" table in your database.')
    expect(steps).toContain('In some cases your server sends people to another page instead: /thanks')
    await page.close()
  }, 60_000)

  it('opens every page and tries the forms, without anything reaching the server', async () => {
    const page = await open('/')
    await ui(page, '.launch').click()
    await ui(page, '.tools .tool').filter({ hasText: 'Do all pages open?' }).click()
    await heading(page, /All \d pages open|things? to look at/)
    const text = await ui(page, '.panel').innerText()
    for (const p of ['/checkout', '/legacy', '/report', '/thanks']) expect(text).toContain(`The page ${p}`)
    expect(text).not.toContain('blank page')
    expect(text).not.toContain('causes an error')
    await ui(page, '.panel .back').click()
    await ui(page, '.tools .tool').filter({ hasText: 'Do the forms cope?' }).click()
    await heading(page, /The forms cope well|things? to look at/)
    const forms = await ui(page, '.panel').innerText()
    if (process.env.WT_SHOTS) await page.screenshot({ path: `${process.env.WT_SHOTS}/next-${major}-forms.png` })
    expect(forms).toContain('A form that says "Subscribe"')
    expect(forms).toContain('It can be sent with nothing filled in.')
    expect(forms).toContain('Pressed twice quickly, it is still sent once.')
    expect(page.url()).toBe(next.url + '/')
    await page.close()
  }, 120_000)

  it('explains a crash with the right file and line', async () => {
    const page = await open('/report')
    await page.locator('button.empty').click()
    await ui(page, '.launch.crash').waitFor()
    await ui(page, '.launch').evaluate((b: HTMLElement) => b.click())
    await heading(page, /What went wrong$/)
    const text = await ui(page, '.panel').innerText()
    expect(text).toContain("Your code used something that isn't there yet")
    const line = fs.readFileSync(path.join(app.dir, 'pages/report.tsx'), 'utf8').split('\n').findIndex((l) => l.includes('box.total}')) + 1
    expect(text).toContain(`pages/report.tsx, line ${line}`)
    await page.close()
  }, 60_000)

  it('What if, launch check and map', async () => {
    const page = await open('/checkout')
    await ui(page, '.launch').click()
    await ui(page, '.tool').filter({ hasText: 'What if the server fails?' }).click()
    await heading(page, /things? to look at|copes well/)
    const text = await ui(page, '.panel').innerText()
    expect(text).toContain('A button that says "Pay now"')
    expect(text).toContain('When the server has an error')
    expect(await page.evaluate(() => fetch('/api/orders').then((r) => r.json()))).toEqual([])
    await ui(page, '.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await ui(page, '.tool').filter({ hasText: 'Is it ready to launch?' }).click()
    await heading(page, /Almost|Not yet|Looks ready/)
    // Links in this app all lead somewhere, apart from the product pages it never made.
    expect(await ui(page, '.panel').innerText()).not.toContain('/checkout"')
    await ui(page, '.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await ui(page, '.tool').filter({ hasText: 'Map of your app' }).click()
    await heading(page, 'Your app has 5 pages')
    expect(await ui(page, '.panel').innerText()).toContain('POST /api/orders')
    await ui(page, '.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await ui(page, '.tool').filter({ hasText: 'How does the shared link look?' }).click()
    await heading(page, 'How the shared link looks')
    await ui(page, '.panel').getByRole('button', { name: 'Back', exact: true }).click()
    await ui(page, '.tool').filter({ hasText: 'What does it know about people?' }).click()
    await heading(page, 'What your app knows about people')
    expect(await ui(page, '.panel').innerText()).toContain('Email address')
    await page.close()
  }, 120_000)

  it('changes words made on the server, and takes them back', async () => {
    const page = await open('/thanks')
    const file = path.join(app.dir, 'app/thanks/page.tsx')
    const before = fs.readFileSync(file, 'utf8')
    await altClick(page, 'h1.thanks')
    await ui(page, '.change').getByRole('button', { name: 'Change the words or the look' }).click()
    await ui(page, '.change input').first().fill('Thanks a lot')
    await ui(page, '.change').getByRole('button', { name: 'Save it in my code' }).click()
    await page.locator('h1.thanks').getByText('Thanks a lot').waitFor()
    await ui(page, '.change').getByRole('button', { name: 'Undo' }).click()
    await page.locator('h1.thanks').getByText('Thank you').waitFor()
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
    await page.close()
  }, 60_000)
})
