import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { traceElement } from '../src/trace'

// Patterns found by reading a real public Lovable app (its code isn't copied here).
const root = fileURLToPath(new URL('./fixtures/lovable', import.meta.url))
function steps(snippet: string): string[][] {
  const lines = fs.readFileSync(`${root}/src/pages/Index.tsx`, 'utf8').split('\n')
  const i = lines.findIndex((l) => l.includes(snippet))
  return traceElement(root, `src/pages/Index.tsx:${i + 1}:${lines[i].indexOf(snippet) + 1}`)!.handlers.map((h) => [h.event, ...h.steps.map((s) => s.text)])
}

describe('patterns from a real Lovable app', () => {
  it('a toast through the re-exported useToast hook', () => {
    expect(steps('<Button className="hello"')).toEqual([['When you click it', 'Your app runs a few lines written right on it.', 'It shows a short message on the screen (a "toast").']])
  })
  it('setTheme from the next-themes package', () => {
    expect(steps('<Button className="dark"')[0][2]).toBe('It switches the color theme (light or dark).')
  })
  it('a Switch with onCheckedChange, plain names for each change, and a cap on long lists', () => {
    expect(steps('<Switch className="focus"')).toEqual([[
      'When you switch it on or off',
      'Your app runs "toggleFocusMode".',
      'It turns "isFocusMode" on or off, and the page updates to match.',
      'It changes "focusProgress", and the page updates to match.',
      'It changes the "sessions" list you see on the page.',
      'It keeps what you typed ("newItem").',
      'It changes "a", and the page updates to match.',
      'It also does 3 more small things (see the code).',
    ]])
  })
})
