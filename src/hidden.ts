/** "Not a problem": findings you looked at and don't want to see again. Kept in .whats-this.json in your project, so every check goes by it. */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { LaunchItem } from './audit.js'

export const HIDDEN_FILE = '.whats-this.json'
type Hidden = Record<string, string>

export function readHidden(root: string): Hidden {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(root, HIDDEN_FILE), 'utf8')).notAProblem
    return list && typeof list === 'object' && !Array.isArray(list) ? list : {}
  } catch { return {} }
}

/** The same finding keeps its key when lines above it come and go. */
export function keyOf(root: string, title: string, p: { file: string; line: number; note?: string }): string {
  let line = ''
  try { line = fs.readFileSync(path.join(root, p.file), 'utf8').split('\n')[p.line - 1]?.trim() ?? '' } catch { /* the file is gone */ }
  return createHash('sha1').update([title, p.file, line, p.note ?? ''].join('|')).digest('hex').slice(0, 10)
}

/** Gives every place its key, and leaves out the ones you hid. */
export function withoutHidden(root: string, items: LaunchItem[]): LaunchItem[] {
  const hidden = readHidden(root)
  return items.map((i) => ({ ...i, places: i.places.map((p) => ({ ...p, key: keyOf(root, i.title, p) })).filter((p) => !hidden[p.key]) })).filter((i) => i.places.length)
}

/** Hides one finding, or shows it again. Only ever writes .whats-this.json. */
export function hide(root: string, key: string, what: string, back = false): boolean {
  if (!/^[0-9a-f]{10}$/.test(key)) return false
  const file = path.join(root, HIDDEN_FILE)
  let all: any = {}
  if (fs.existsSync(file)) { try { all = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return false } }
  const list = { ...readHidden(root) }
  if (back) { if (!list[key]) return false; delete list[key] } else list[key] = what.replace(/\s+/g, ' ').slice(0, 200)
  fs.writeFileSync(file, JSON.stringify({ ...all, notAProblem: list }, null, 2) + '\n')
  return true
}

export const hiddenLine = (root: string): string => { const n = Object.keys(readHidden(root)).length; return n ? `You marked ${n} finding${n === 1 ? '' : 's'} as "not a problem". See ${n === 1 ? 'it' : 'them'} with: npx whats-this hidden` : '' }
export function hiddenText(root: string): string {
  const all = Object.entries(readHidden(root))
  return all.length ? ['Marked as "not a problem", so no check shows them:', ...all.map(([k, w]) => `  ${k}  ${w}`), '', 'Show one again: npx whats-this hidden --show=<the code in front>'].join('\n') : 'Nothing is hidden. In the WhatsThis panel, press "Not a problem" on a finding to hide it.'
}
