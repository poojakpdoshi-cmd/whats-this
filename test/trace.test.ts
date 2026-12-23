import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { traceElement, safeProjectPath, tourLine } from '../src/trace'

const example = fileURLToPath(new URL('../example', import.meta.url))
let root = ''

const write = (rel: string, code: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  fs.writeFileSync(path.join(root, rel), code)
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-trace-'))
  write('src/lib/db.ts', [
    "import { createClient } from '@supabase/supabase-js'",
    "export const supabase = createClient('url', 'key')",
    'export async function saveNote(text: string) {',
    "  await supabase.from('notes').insert({ text })",
    '}',
  ].join('\n'))
  write('src/Notes.tsx', [
    "import { useState } from 'react'",
    "import { saveNote } from '@/lib/db'",
    "import { useNavigate } from 'react-router-dom'",
    'export function Notes({ onDone }: { onDone: () => void }) {',
    "  const [text, setText] = useState('')",
    '  const navigate = useNavigate()',
    '  function clean(v: string) { return v.trim() }',
    '  async function submit(e: any) {',
    '    e.preventDefault()',
    '    await saveNote(clean(text))',
    "    localStorage.setItem('lastNote', text)",
    "    navigate('/notes')",
    '  }',
    '  return (',
    '    <form onSubmit={submit}>',
    '      <input value={text} onChange={(e) => setText(e.target.value)} />',
    '      <button type="button" onClick={onDone}>Close</button>',
    '      <p>Hello</p>',
    '    </form>',
    '  )',
    '}',
  ].join('\n'))
})

describe('traceElement', () => {
  it('follows the demo Pay button into the API file', () => {
    const t = traceElement(example, 'src/App.tsx:20:5')!
    expect(t.files).toEqual(['src/App.tsx', 'src/api/orders.ts'])
    expect(t.handlers).toHaveLength(1)
    expect(t.handlers[0].event).toBe('When you click it')
    expect(t.handlers[0].steps.map((s) => s.text)).toEqual([
      'Your app runs pay (App.tsx, line 14).',
      'It updates what you see on screen by changing "paying".',
      'It calls createOrder from api/orders.ts, line 3.',
      'That sends data to a server: POST /api/orders',
    ])
    expect(t.handlers[0].steps[3].depth).toBe(1)
  })

  it('explains a form submit with a database, storage and page change', () => {
    const t = traceElement(root, 'src/Notes.tsx:15:5')!
    const texts = t.handlers[0].steps.map((s) => s.text)
    expect(t.handlers[0].event).toBe('When you submit it')
    expect(texts).toEqual([
      'Your app runs submit (Notes.tsx, line 8).',
      'It stops the browser from doing its usual thing (like reloading the page when a form is sent).',
      'It calls saveNote from lib/db.ts, line 3.',
      'That adds a new row to the "notes" table in your database.',
      'It runs clean (Notes.tsx, line 7).',
      `It saves "lastNote" in this browser's storage.`,
      'It takes you to another page: /notes',
    ])
    expect(t.files).toEqual(['src/Notes.tsx', 'src/lib/db.ts'])
  })

  it('explains inline functions and functions passed in from outside', () => {
    const input = traceElement(root, 'src/Notes.tsx:16:7')!
    expect(input.handlers[0].event).toBe('When you change it')
    expect(input.handlers[0].steps.map((s) => s.text)).toEqual([
      'Your app runs a small function written right here (Notes.tsx, line 16).',
      'It updates what you see on screen by changing "text".',
    ])
    const close = traceElement(root, 'src/Notes.tsx:17:7')!
    expect(close.handlers[0].steps[0].text).toBe('It runs onDone, a function given to this part by the part of the app around it.')
  })

  it('returns no handlers for elements that only show things', () => {
    expect(traceElement(root, 'src/Notes.tsx:18:7')!.handlers).toEqual([])
  })

  it('refuses paths outside the project, node_modules and non-code files', () => {
    expect(safeProjectPath(root, '../../etc/passwd')).toBeNull()
    expect(safeProjectPath(root, '/etc/hosts')).toBeNull()
    expect(safeProjectPath(root, 'node_modules/x/index.js')).toBeNull()
    expect(safeProjectPath(root, '.env')).toBeNull()
    expect(traceElement(root, '../secret.tsx:1:1')).toBeNull()
    expect(traceElement(root, 'nope')).toBeNull()
  })
})

describe('where data goes', () => {
  it('says plainly where each kind of data ends up', async () => {
    const { whereFor } = await import('../src/trace')
    expect(whereFor('/api/orders')).toBe('your server at /api/orders')
    expect(whereFor('https://api.stripe.com/v1/charges')).toBe('api.stripe.com, a service outside your app')
    const t = traceElement(root, 'src/Notes.tsx:15:5')!
    expect(t.handlers[0].steps.map((s) => s.where).filter(Boolean)).toEqual(['the "notes" table in your database', `this browser's own storage (under "lastNote")`])
  })
})

describe('tourLine', () => {
  it('picks the most telling thing each part does', () => {
    expect(tourLine(example, 'src/App.tsx:20:5')).toBe('When you click it, it sends data to a server: POST /api/orders')
    expect(tourLine(root, 'src/Notes.tsx:15:5')).toBe('When you submit it, it adds a new row to the "notes" table in your database.')
    expect(tourLine(root, 'src/Notes.tsx:16:7')).toBe('When you change it, it updates what you see on screen by changing "text".')
    expect(tourLine(root, 'src/Notes.tsx:18:7')).toBe('Nothing runs when you use it.')
    expect(tourLine(root, '../x.tsx:1:1')).toBeNull()
  })
})

describe('reliability', () => {
  it('re-reads a file after it changes, and skips very large files', () => {
    write('src/Live.tsx', "export const L = () => <button onClick={() => alert('hi')}>Hi</button>")
    expect(traceElement(root, 'src/Live.tsx:1:24')!.handlers[0].steps.map((s) => s.kind)).toEqual(['run', 'popup'])
    write('src/Live.tsx', "export const L = () => <button onClick={() => localStorage.setItem('k', 'v')}>Hi</button>")
    const later = new Date(Date.now() + 5000)
    fs.utimesSync(path.join(root, 'src/Live.tsx'), later, later)
    expect(traceElement(root, 'src/Live.tsx:1:24')!.handlers[0].steps.map((s) => s.kind)).toEqual(['run', 'storage'])
    write('src/Huge.tsx', 'export const H = () => <button>Hi</button>\n' + '// filler\n'.repeat(120_000))
    expect(traceElement(root, 'src/Huge.tsx:1:24')).toBeNull()
  })
})
