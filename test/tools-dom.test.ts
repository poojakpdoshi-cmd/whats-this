// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { shareCard } from '../src/share'
import { judgeCalls } from '../src/speed'
import { WORDS } from '../src/words'
import { mountOverlay } from '../src/overlay'
import { setLang } from '../src/i18n'

const page = (head: string) => shareCard(`<html><head>${head}</head><body><div id="root"></div></body></html>`, 'https://shop.example/cart')
const lines = (head: string) => page(head).findings.flatMap((f) => f.lines).join(' ')

describe('the shared link', () => {
  it('is fine when everything is there', () => {
    const c = page('<title>Shop</title><meta property="og:title" content="Chai &amp; more"><meta name="description" content="Tea for you."><meta property="og:image" content="https://shop.example/a.png">')
    expect(c).toEqual({ title: 'Chai & more', description: 'Tea for you.', image: 'https://shop.example/a.png', findings: [] })
  })
  it('says what is missing', () => {
    expect(lines('')).toMatch(/no title.*no description.*no picture/)
    expect(lines('<title>Vite + React</title>')).toContain('starter one')
    expect(lines('<title>a</title><meta property="og:image" content="/a.png">')).toContain('not a full one')
    expect(lines('<title>a</title><meta property="og:image" content="http://localhost:3000/a.png">')).toContain('on your own computer')
    expect(page('<title>a</title><meta property="og:image" content="/a.png">').image).toBe('https://shop.example/a.png')
  })
})

describe('slow calls', () => {
  const call = (url: string, ms = 50, bytes = 100) => ({ url, kind: 'fetch', ms, bytes })
  it('names slow, repeated and big ones, and lets twice pass', () => {
    expect(judgeCalls([call('/api/a'), call('/api/a'), { ...call('/x.js', 9000), kind: 'script' }])).toEqual([])
    const out = judgeCalls([call('/api/slow', 2300), ...Array.from({ length: 6 }, () => call('/api/many')), call('/api/big', 50, 2_000_000)])
    expect(out.map((f) => [f.what, f.level])).toEqual([['the call to /api/slow', 'look'], ['the call to /api/many', 'bad'], ['the call to /api/big', 'look']])
    expect(out[0].lines).toEqual(['It took 2.3 seconds to answer.'])
    expect(out[2].lines[0]).toContain('2.0 MB')
  })
})

it('explains every word in all three languages', () => {
  for (const w of WORDS) { expect(w).toHaveLength(4); for (const t of w) expect(t.length).toBeGreaterThan(1); expect(w[3]).toMatch(/[\u0900-\u097f]/) }
})

it('switches a window that is already open, and never the app', () => {
  document.body.innerHTML = '<button data-wt-loc="src/A.tsx:1:1">Stop</button>'
  const o = mountOverlay({ root: '/p', hint: false })
  document.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }))
  const title = () => o.host.shadowRoot!.querySelector('.card h2')!.textContent
  setLang('hinglish')
  expect(title()).toBe('Yeh ek button hai jis par "Stop" likha hai')
  setLang('en')
  expect(title()).toBe('This is a button that says "Stop"')
  expect(document.querySelector('button')!.textContent).toBe('Stop')
  o.destroy()
})
