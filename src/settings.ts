/** "Settings your app needs": every name your code reads from .env, what is missing, and what it is for. Never a value. */
import fs from 'node:fs'
import path from 'node:path'
import { readEnvFiles } from './env.js'
import { isNext, openFile, sourceFiles } from './project.js'

export interface Setting {
  name: string
  /** ok: it has a value here. missing: it has none. example: it still says "your-key-here". */
  state: 'ok' | 'missing' | 'example'
  /** Your code has something to fall back on. */
  optional: boolean
  /** It is put into the page, where everyone can read it. */
  open: boolean
  hint: string
  places: { file: string; line: number }[]
  /** Why it can't work the way it is written. */
  wrong?: string
}
export interface SettingsReport { settings: Setting[]; unused: string[]; hasFiles: boolean }

/** Set by the tools themselves. */
const BUILT_IN = /^(NODE_ENV|MODE|DEV|PROD|SSR|BASE_URL|PORT|HOST|CI|TZ|HOME|PATH|PWD|DEBUG|ANALYZE|TURBOPACK|NEXT_RUNTIME|NEXT_PHASE|VERCEL(_.*)?|NEXT_PUBLIC_VERCEL_.*|NETLIFY|RENDER|npm_.*|WHATSTHIS_.*)$/
const HINTS: [RegExp, string][] = [
  [/SUPABASE.*(SERVICE|SECRET)/, 'Supabase, under Project settings, API keys. This one opens everything: only for your server.'], [/SUPABASE.*URL/, 'Supabase, under Project settings, Data API.'], [/SUPABASE/, 'Supabase, under Project settings, API keys. The public ("anon" or "publishable") one.'],
  [/STRIPE.*WEBHOOK/, 'Stripe, on the page of your webhook ("signing secret").'], [/STRIPE.*(PUBLISHABLE|PUBLIC)/, 'Stripe, under Developers, API keys. Starts with pk_.'], [/STRIPE/, 'Stripe, under Developers, API keys. Use the test key until you launch.'],
  [/RAZORPAY/, 'Razorpay, under Settings, API keys.'], [/OPENAI/, 'OpenAI, on the API keys page of your account.'], [/ANTHROPIC|CLAUDE/, 'Anthropic Console, under API keys.'], [/GEMINI|GOOGLE_GENERATIVE/, 'Google AI Studio, under API keys.'],
  [/FIREBASE/, 'Firebase console, under Project settings.'], [/CLERK/, 'Clerk, under API keys.'], [/RESEND/, 'Resend, under API keys.'], [/(AUTH|JWT|SESSION|COOKIE).*SECRET/, 'You make this one up: a long random text. Use another one on your live app.'],
  [/(GOOGLE|GITHUB).*(CLIENT|ID|SECRET)/, 'The "OAuth" page of that service, where you set up signing in with it.'], [/DATABASE_URL|POSTGRES|MONGO|DIRECT_URL/, 'Your database provider calls it the connection string.'], [/(APP|SITE|BASE|PUBLIC|AUTH).*URL/, 'The address of your app. It is a different one on your live app.'],
]
const EXAMPLE = /^(your|my|xxx|changeme|change-me|todo|replace|<|\.\.\.|placeholder|example)|[-_ ](here|goes-here)$|^sk[-_]\.\.\.|x{6,}/i

export function settingsReport(root: string): SettingsReport {
  const found = new Map<string, Setting>()
  const next = isNext(root)
  const values = readEnvFiles(root)
  const extra = fs.existsSync(root) ? fs.readdirSync(root).filter((f) => /\.config\.[cm]?[jt]s$|^(middleware|proxy|server|index)\.[cm]?[jt]s$/.test(f)) : []
  const files = [...new Set([...sourceFiles(root), ...extra])]
  const note = (name: string, file: string, line: number, optional: boolean, wrong?: string) => {
    if (BUILT_IN.test(name) || name.endsWith('_')) return
    const s = found.get(name) ?? { name, state: !values[name] ? 'missing' : EXAMPLE.test(values[name]) ? 'example' : 'ok', optional: true, open: /^(VITE_|NEXT_PUBLIC_|REACT_APP_)/.test(name), hint: HINTS.find(([re]) => re.test(name))?.[1] ?? '', places: [] } as Setting
    if (!optional) s.optional = false
    if (wrong) s.wrong ??= wrong
    if (s.places.length < 10 && !s.places.some((p) => p.file === file && p.line === line)) s.places.push({ file, line })
    found.set(name, s)
  }
  let all = ''
  for (const f of files) {
    const text = openFile(root, f)?.sf.text ?? (() => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } })()
    all += text
    const isConfig = extra.includes(f)
    const onServer = isConfig || /^(server|api|functions|supabase|scripts|prisma|netlify)\//.test(f) || /(^|\/)(route|middleware|proxy)\.[jt]s$|(^|\/)pages\/api\//.test(f) || /^\s*['"]use server['"]/.test(text) || /from ['"](node:|express|fs|http)/.test(text)
    const inBrowser = next ? /^\s*['"]use client['"]/.test(text) : !onServer
    text.split('\n').forEach((l, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(l)) return
      const optional = (after: string) => /^\s*(\)|!)?\s*(\?\?|\|\||\?(?!\.))/.test(after)
      for (const m of l.matchAll(/(process\.env|import\.meta\.env|Deno\.env\.get)(?:\.([A-Z][A-Z0-9_]*)|(?:\[|\()\s*['"`]([A-Za-z]\w*)['"`]\s*[\])])/g)) {
        const name = m[2] ?? m[3]
        const vite = m[1] === 'import.meta.env'
        const wrong = vite && !name.startsWith('VITE_') && !next ? `It is always empty in the page: Vite only passes on names that start with VITE_. Rename it to VITE_${name}, but only if everyone may see it. A secret belongs on a server.`
          : vite && next ? 'Next.js has no import.meta.env, so it is always empty. Use process.env instead.'
          : m[1] === 'process.env' && inBrowser && next && !name.startsWith('NEXT_PUBLIC_') ? 'It is always empty in the page: Next.js only passes on names that start with NEXT_PUBLIC_. If it is a secret, use it in code on your server instead.'
          : m[1] === 'process.env' && inBrowser && !next && !name.startsWith('REACT_APP_') && fs.existsSync(path.join(root, 'index.html')) ? `It stops your app in the browser ("process is not defined"). With Vite, use import.meta.env.VITE_${name.replace(/^(VITE_|NEXT_PUBLIC_|REACT_APP_)/, '')}, but only if everyone may see it.` : undefined
        note(name, f, i + 1, optional(l.slice(m.index + m[0].length)), wrong)
      }
      const open = /(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(process\.env|import\.meta\.env)\b/.exec(l)
      if (open) for (const p of open[1].split(',')) { const n = /^\s*([A-Z][A-Z0-9_]*)/.exec(p); if (n) note(n[1], f, i + 1, /=/.test(p)) }
    })
  }
  // Prisma reads its own.
  const prisma = (() => { try { return fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8') } catch { return '' } })()
  prisma.split('\n').forEach((l, i) => { for (const m of l.matchAll(/\benv\("(\w+)"\)/g)) note(m[1], 'prisma/schema.prisma', i + 1, false) })

  const bad = (s: Setting) => (s.wrong ? 0 : s.state === 'ok' ? 3 : s.optional ? 2 : 1)
  // Some packages read these by themselves, so no line of yours names them.
  const quiet = /^(DATABASE_URL|DIRECT_URL|AUTH_|NEXTAUTH_|CLERK_|NEXT_PUBLIC_CLERK_|OPENAI_API_KEY|ANTHROPIC_API_KEY|GOOGLE_|SENTRY_|TURSO_|UPSTASH_|KV_|BLOB_|REDIS_|NEXT_TELEMETRY)/
  return {
    settings: [...found.values()].sort((a, b) => bad(a) - bad(b) || (a.name < b.name ? -1 : 1)),
    unused: Object.keys(values).filter((n) => !found.has(n) && !BUILT_IN.test(n) && !quiet.test(n) && !all.includes(n)).sort(),
    hasFiles: Object.keys(values).length > 0,
  }
}

export function settingsHeadline(r: SettingsReport): string {
  const need = r.settings.filter((s) => s.wrong || (s.state !== 'ok' && !s.optional)).length
  if (!r.settings.length) return 'Your app needs no settings'
  return need ? `${need} setting${need === 1 ? '' : 's'} need${need === 1 ? 's' : ''} you` : `All ${r.settings.length} settings are there`
}

const stateText = (s: Setting) => s.wrong ?? (s.state === 'ok' ? 'It has a value here.' : s.state === 'example' ? 'It still has the example text. Put the real value in.' : s.optional ? 'It has no value here. Your code copes without it.' : 'It has no value here, so what needs it may not work.')
export const settingLines = (s: Setting) => [stateText(s), ...(s.hint && s.state !== 'ok' ? [`Where to find it: ${s.hint}`] : []), ...(s.open ? ['Everyone who opens your app can read this one.'] : [])]

/** What to type in at the place your app will live. Names only. */
export const envExample = (r: SettingsReport) => ['# The settings this app needs. Copy this file to .env.local and fill in your own values.', '# Never put real values in this file: it goes along with your code.', '',
  ...r.settings.flatMap((s) => [...(s.hint ? [`# ${s.hint}`] : []), ...(s.open ? ['# Everyone can read this one.'] : []), `${s.name}=`, ''])].join('\n')

export const settingsText = (r: SettingsReport) => [settingsHeadline(r) + '.', ...r.settings.flatMap((s) => ['', `${s.wrong || (s.state !== 'ok' && !s.optional) ? '✗' : s.state === 'ok' ? '✓' : '·'} ${s.name}  (${s.places[0].file}, line ${s.places[0].line})`, ...settingLines(s).map((l) => `  ${l}`)]),
  ...(r.unused.length ? ['', `In your .env files, but nothing seems to use them: ${r.unused.join(', ')}`] : []),
  ...(r.settings.length ? ['', 'Your live app needs these too. Type them in where you host it: your .env files stay on this computer.'] : [])].join('\n')
