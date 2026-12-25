import { describe, it, expect } from 'vitest'
import { comparePages, steady, headline, type PageSnapshot, type PartResult } from '../src/compare'
import { onlyReads, sentFields } from '../src/check'

const part = (p: Partial<PartResult> = {}): PartResult => ({ file: 'src/App.tsx', loc: 'src/App.tsx:10:5', kind: 'a button', label: 'Save', components: ['App'], nth: 0, disabled: false, calls: [], shows: [], hides: [], goes: [], other: [], errors: [], ...p })
const page = (parts: PartResult[], more: Partial<PageSnapshot> = {}): PageSnapshot => ({ path: '/', at: '', parts, text: ['Title'], errors: [], skipped: 0, ...more })
const save = { method: 'POST', url: '/api/save', held: true, status: null, sends: { total: '30' } }
const one = (a: Partial<PartResult>, b: Partial<PartResult>) => comparePages(page([part(a)]), page([part(b)]))[0]

describe('comparing before and after an edit', () => {
  it('says nothing when only the lines moved', () => {
    expect(comparePages(page([part({ calls: [save] })]), page([part({ loc: 'src/App.tsx:44:9', calls: [save] })]))).toEqual([])
    expect(headline([], 3)).toBe('All 3 parts still work the same')
  })
  it('spots a button that went dead, vanished, errors or sends the wrong thing', () => {
    expect(one({ calls: [save], shows: ['Saved'] }, {})).toMatchObject({ level: 'broke', lines: expect.arrayContaining(['Nothing happens any more when you use it.', 'It no longer talks to your server (POST /api/save).']) })
    expect(comparePages(page([part()]), page([]))[0]).toMatchObject({ level: 'broke', lines: ['It is gone from this page.'] })
    expect(one({}, { errors: ['x is not a function'] })).toMatchObject({ level: 'broke', lines: ['It now causes an error: x is not a function'] })
    expect(one({ calls: [save] }, { calls: [{ ...save, sends: { total: 'null' } }] })).toMatchObject({ level: 'broke', lines: ['It now sends total = null instead of 30.'] })
    expect(one({ calls: [save] }, { calls: [{ ...save, sends: { total: '27' } }] })).toMatchObject({ level: 'changed' })
    expect(one({ calls: [save] }, { calls: [save, save] }).lines[0]).toContain('2 times instead of 1')
    expect(one({ goes: ['/about'] }, { goes: ['/abuot'] })).toMatchObject({ level: 'changed', lines: ['It now opens /abuot instead of /about.'] })
    expect(one({}, { disabled: true }).level).toBe('broke')
  })
  it('follows a button whose words changed, and tells apart buttons that look alike', () => {
    expect(one({ label: 'Pay' }, { label: 'Buy now' })).toMatchObject({ level: 'changed', lines: ['Its words changed from "Pay" to "Buy now".'] })
    const rows = (dead: number) => [0, 1, 2].map((nth) => part({ label: 'Remove', nth, loc: `src/App.tsx:${nth + 1}:1`, shows: nth === dead ? [] : ['Removed'] }))
    const found = comparePages(page(rows(-1)), page(rows(1)))
    expect(found).toHaveLength(1)
    expect(found[0].loc).toBe('src/App.tsx:2:1')
  })
  it('puts an empty page and lost values first, and ignores what differs on every run', () => {
    expect(comparePages(page([part()]), page([], { text: [], errors: ['boom'] }))).toMatchObject([{ level: 'broke', lines: ['The whole page is empty now.', 'The error is: boom'] }])
    expect(comparePages(page([]), page([], { text: ['Rs NaN'] }))[0]).toMatchObject({ level: 'broke' })
    const at = (t: string) => comparePages(page([part({ shows: ['Saved at 10:00'] })]), page([part({ shows: [`Saved at ${t}`] })]))
    expect(steady(at('10:05'), at('10:06'))).toEqual([])
    expect(steady(at('10:05'), at('10:05'))).toHaveLength(1)
  })
})

describe('what a hidden copy may really send', () => {
  it('only lets reads through', () => {
    const q = (query: string) => JSON.stringify({ query })
    for (const [m, u, b] of [['GET', '/api/items'], ['HEAD', '/x'], ['POST', '/graphql', q('query { me }')], ['POST', '/graphql', q('{ me }')], ['GET', '/pay?_rsc=1']] as const) expect(onlyReads(m, u, b), `${m} ${u}`).toBe(true)
    for (const [m, u, b] of [['POST', '/api/orders'], ['PUT', '/a'], ['PATCH', '/a'], ['DELETE', '/a'], ['GET', '/api/delete?id=1'], ['GET', '/auth/logout'], ['POST', '/graphql', q('mutation { pay }')], ['POST', '/graphql', q('query a { x } mutation b { pay }')], ['POST', '/graphql', 'junk'], ['POST', 'not a url at all://']] as const) expect(onlyReads(m, u, b), `${m} ${u}`).toBe(false)
    expect(onlyReads('POST', '/api/search', '', ['/api/search'])).toBe(true)
  })
  it('keeps private values out of the notes', () => {
    expect(sentFields(JSON.stringify({ total: 30, email: 'a@b.c', password: 'x', name: '', lost: null }))).toEqual({ total: '30', email: '[hidden]', password: '[hidden]', name: '(nothing)', lost: 'null' })
  })
})
