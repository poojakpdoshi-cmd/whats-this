/**
 * Remembers recent clicks in node_modules/.cache/whats-this/clicks.json so a
 * coding agent (Claude Code, Cursor) can ask "what did I just click?" through
 * the WhatsThis MCP server. Only locations and facts are stored, never code.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ElementFacts } from './explain.js'

export interface StoredClick {
  loc: string
  /** The form around it, for a submit button that lives in a file of its own. */
  form?: string
  facts: ElementFacts
  /** "What really happened" lines, if the person pressed "Do it for real". */
  live: string[]
  at: string
}

const KEEP = 10

export function clicksFile(root: string): string {
  return path.join(root, 'node_modules', '.cache', 'whats-this', 'clicks.json')
}

export function readClicks(root: string): StoredClick[] {
  try {
    const data = JSON.parse(fs.readFileSync(clicksFile(root), 'utf8'))
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

export function saveClick(root: string, click: StoredClick): void {
  const file = clicksFile(root)
  const existing = readClicks(root)
  // Same element again (for example after "Do it for real"): update it in place.
  const rest = existing.filter((c) => c.loc !== click.loc)
  const next = [click, ...rest].slice(0, KEEP)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(next, null, 2))
}
