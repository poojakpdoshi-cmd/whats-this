import fs from 'node:fs'
import path from 'node:path'

/** Reads KEY=value lines from .env files, the way Vite and Next.js do for the dev server. */
export function readEnvFiles(cwd: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const name of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    let text = ''
    try { text = fs.readFileSync(path.join(cwd, name), 'utf8') } catch { continue }
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line)
      if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return env
}
