/** Small notes in node_modules/.cache/whats-this: remembered pages, the last check, the last reported problem. */
import fs from 'node:fs'
import path from 'node:path'
import type { PageSnapshot } from './compare.js'
import type { ElementFacts } from './explain.js'

export interface RememberedPage { snapshot: PageSnapshot; mark: number }
export interface CheckNote { path: string; findings: { level: string; what: string; lines: string[]; loc?: string }[]; edit: string; at: string }
export interface ProblemNote { problem: string; live: string[]; edit: string; loc: string; form?: string; facts: ElementFacts; at: string }

export interface ErrorNote { message: string; frames: { fn: string; file: string; line: number; column: number; exact?: boolean }[]; path: string; at: string }
export type PageCheckNote = Partial<Record<'phone' | 'access' | 'whatif' | 'speed' | 'share' | 'pages' | 'forms', { path: string; findings: { what: string; lines: string[]; loc?: string; level?: string }[]; at: string }>>

const KEEP_PAGES = 20
const fileFor = (root: string, name: string) => path.join(root, 'node_modules', '.cache', 'whats-this', `${name}.json`)

export function readNote<T>(root: string, name: string): T | null {
  try { return JSON.parse(fs.readFileSync(fileFor(root, name), 'utf8')) as T } catch { return null }
}

export function saveNote<T>(root: string, name: string, note: T): void {
  fs.mkdirSync(path.dirname(fileFor(root, name)), { recursive: true })
  fs.writeFileSync(fileFor(root, name), JSON.stringify(note, null, 2))
}

export function readPages(root: string): Record<string, RememberedPage> {
  const pages = readNote<Record<string, RememberedPage>>(root, 'pages')
  return Object.assign(Object.create(null), pages && typeof pages === 'object' ? pages : {})
}

export function savePage(root: string, snapshot: PageSnapshot, mark: number): void {
  const { [snapshot.path]: _old, ...rest } = readPages(root)
  saveNote(root, 'pages', Object.fromEntries([[snapshot.path, { snapshot, mark }], ...Object.entries(rest)].slice(0, KEEP_PAGES)))
}
