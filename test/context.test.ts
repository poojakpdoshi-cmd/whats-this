import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { traceElement } from '../src/trace'
import { fixContext, countTokens, sliceCode } from '../src/context'
import { savingText, pressLines } from '../src/panel'

const root = fs.mkdtempSync('/tmp/wt-context-')
const filler = (n: number, name: string) => Array.from({ length: n }, (_, i) => `function ${name}${i}() { return ${i} }`).join('\n')
fs.mkdirSync(`${root}/src`)
fs.writeFileSync(`${root}/src/api.ts`, `const apiKey = "super-secret-value"\n${filler(80, 'unrelated')}\nconst BASE = '/api'\nexport async function save(total: number) {\n  await fetch(BASE + '/save', { method: 'POST', headers: { apiKey }, body: String(total) })\n}\n`)
fs.writeFileSync(`${root}/src/App.tsx`, [
  "import { useState } from 'react'", "import { save } from './api'", filler(120, 'other'), 'const RATE = 2',
  'export function App() {', '  const [total, setTotal] = useState(1)', '  const [unusedThing, setUnusedThing] = useState(0)',
  '  async function pay() {', '    await save(total * RATE)', '  }',
  '  return <main>', '    <p>{unusedThing}</p>', '    <button onClick={pay}>Pay</button>', '  </main>', '}',
].join('\n'))
const line = fs.readFileSync(`${root}/src/App.tsx`, 'utf8').split('\n').findIndex((l) => l.includes('<button')) + 1
const trace = traceElement(root, `src/App.tsx:${line}:5`)!
const facts = { kind: 'a button', label: 'Pay', components: ['App'] }

describe('Token saver', () => {
  it('keeps the lines behind the part and leaves the rest out', () => {
    const { code, files } = sliceCode(root, trace)
    expect(files).toEqual(['src/App.tsx', 'src/api.ts'])
    for (const needed of ['<button onClick={pay}>', 'await save(total * RATE)', 'const RATE = 2', 'const [total, setTotal]', "import { save } from './api'", 'export async function save', "const BASE = '/api'"]) expect(code).toContain(needed)
    for (const noise of ['unrelated', 'other0', 'unusedThing', "from 'react'", 'super-secret-value']) expect(code).not.toContain(noise)
  })
  it('counts both sides the same way and says so', () => {
    const c = fixContext(root, trace, facts, { problem: 'It charges too much', live: ['Error: x'], edit: '-a\n+b' })
    expect(c.tokens).toBe(Math.ceil(c.text.length / 4))
    expect(c.wholeTokens).toBe(countTokens([`${root}/src/App.tsx`, `${root}/src/api.ts`].map((f) => fs.readFileSync(f, 'utf8')).join('\n')))
    expect(c.tokens).toBeLessThan(c.wholeTokens / 3)
    expect(c.text).toContain('Problem: It charges too much')
    expect(savingText(c)).toMatch(/instead of about .* 2 files/)
  })
  it('does not claim a saving on tiny files', () => {
    expect(savingText({ tokens: 200, wholeTokens: 150, files: ['a'] })).toContain('costs about the same')
  })
  it('tells an AI what a press did', () => {
    expect(pressLines({ disabled: false, errors: ['x'], calls: [{ method: 'POST', url: '/a', held: true, status: null, sends: { t: '1' } }], shows: ['Hi'], hides: [], goes: [], other: [] } as any)).toEqual(['Error: x', 'It tries to send POST /a with t = 1 (held back by WhatsThis, not sent)', 'The screen shows: "Hi"'])
  })
})
