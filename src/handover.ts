/** Two files made from your code: a README for people, and notes for your AI (AGENTS.md). Facts only. What the code can't tell stays a blank to fill in. */
import fs from 'node:fs'
import path from 'node:path'
import { appMap } from './map.js'
import { isNext, openFile, pagesOf, sourceFiles } from './project.js'
import { SERVICES } from './privacy.js'
import { settingsReport } from './settings.js'

const read = (root: string, f: string) => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } }

interface Facts { name: string; title: string; pm: string; scripts: Record<string, string>; stack: string[]; services: string[]; ui: string[]; folders: [string, string][]; node: string }

const STACK: [string, string][] = [['next', 'Next.js'], ['react', 'React'], ['vite', 'Vite'], ['typescript', 'TypeScript'], ['tailwindcss', 'Tailwind CSS'], ['react-router-dom', 'React Router'], ['react-router', 'React Router'], ['zustand', 'Zustand'], ['@tanstack/react-query', 'TanStack Query'], ['@prisma/client', 'Prisma'], ['drizzle-orm', 'Drizzle'], ['express', 'Express'], ['hono', 'Hono'], ['framer-motion', 'Framer Motion'], ['motion', 'Motion'], ['vitest', 'Vitest'], ['@playwright/test', 'Playwright']]
const FOLDERS: [RegExp, string][] = [[/(^|\/)components\/ui$/, 'small building blocks, like buttons and boxes'], [/(^|\/)components$/, 'parts of the pages'], [/(^|\/)pages$/, 'the pages'], [/^(src\/)?app$/, 'the pages, one folder each'], [/(^|\/)hooks$/, 'shared logic for the parts'], [/(^|\/)(lib|utils)$/, 'small helpers'], [/(^|\/)(context|store|stores)$/, 'data that several parts share'], [/(^|\/)api$/, 'code that talks to a server, or answers it'], [/(^|\/)(styles)$/, 'how it looks'], [/^(server|functions)$/, 'code that runs on the server'], [/^supabase$/, 'the database: tables and rules'], [/^prisma$/, 'the database: tables']]

function factsOf(root: string): Facts {
  let pkg: any = {}
  try { pkg = JSON.parse(read(root, 'package.json')) } catch { /* none */ }
  const deps = { ...pkg.devDependencies, ...pkg.dependencies }
  const files = sourceFiles(root)
  const dirs = new Set(files.flatMap((f) => { const p = f.split('/').slice(0, -1); return p.map((_, i) => p.slice(0, i + 1).join('/')) }))
  for (const d of ['supabase', 'prisma']) if (fs.existsSync(path.join(root, d))) dirs.add(d)
  const name = String(pkg.name ?? path.basename(root))
  const html = /<title>([^<]+)<\/title>/i.exec(read(root, 'index.html'))?.[1]?.trim()
  const layout = files.find((f) => /^(src\/)?app\/layout\.[jt]sx?$/.test(f))
  const nextTitle = layout ? /title:\s*(?:\{[^}]*default:\s*)?['"`]([^'"`]+)/.exec(openFile(root, layout)!.sf.text)?.[1] : undefined
  const title = [html, nextTitle].find((t) => t && !/^(vite|react app|my app|document|untitled|create next app|app)\b/i.test(t)) ?? name.replace(/^@.*\//, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase())
  const seen = new Set<string>()
  const services = Object.keys(pkg.dependencies ?? {}).flatMap((d) => SERVICES.filter(([re]) => re.test(d)).map(([, s]) => s.split(':')[0])).filter((s) => !seen.has(s) && seen.add(s))
  const major = (v: unknown) => /\d+/.exec(String(v ?? ''))?.[0] ?? ''
  return {
    name, title, pm: ['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock'].some((f) => fs.existsSync(path.join(root, f))) ? (fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : 'bun') : 'npm',
    scripts: pkg.scripts ?? {}, stack: [...new Set(STACK.filter(([d]) => deps[d]).map(([d, n]) => `${n}${major(deps[d]) && !/latest|\*/.test(deps[d]) ? ` ${major(deps[d])}` : ''}`))], services,
    ui: files.filter((f) => /(^|\/)components\/ui\/[^/]+$/.test(f)).map((f) => f.split('/').pop()!.replace(/\.\w+$/, '')),
    folders: [...dirs].sort().flatMap((d): [string, string][] => { const f = FOLDERS.find(([re]) => re.test(d)); return f ? [[d, f[1]]] : [] }),
    node: String(pkg.engines?.node ?? ''),
  }
}

const run = (f: Facts, script: string) => (f.pm === 'npm' ? `npm run ${script}` : `${f.pm} ${f.pm === 'bun' ? 'run ' : ''}${script}`)

export function readmeText(root: string): string {
  const f = factsOf(root)
  const { pages } = pagesOf(root)
  const { settings } = settingsReport(root)
  const dev = ['dev', 'start'].find((s) => f.scripts[s])
  return [
    `# ${f.title}`, '', '[Say in one sentence what this app does, and for whom.]', '',
    ...(pages.length > 1 ? ['## Pages', '', ...pages.filter((p) => !/\*/.test(p.route)).map((p) => `- \`${p.route}\`: [what people do here]`), ''] : []),
    '## Run it on your computer', '', `You need [Node.js](https://nodejs.org)${f.node ? ` ${f.node}` : ''}.`, '', '```sh', `${f.pm} install`, ...(dev ? [run(f, dev)] : []), '```', '',
    ...(settings.length ? ['## Settings', '', 'Make a file named `.env.local` with these. Never share the real values.', '', '| Name | Needed | Where to find it |', '| --- | --- | --- |', ...settings.map((s) => `| \`${s.name}\` | ${s.optional ? 'no' : 'yes'} | ${s.hint || '[where to find it]'} |`), ''] : []),
    ...(f.scripts.build ? ['## Put it online', '', `\`${run(f, 'build')}\` makes the finished app.${settings.length ? ' Type the settings above in at the place where you host it.' : ''}`, ''] : []),
    ...(f.stack.length ? ['## Made with', '', f.stack.join(', ') + (f.services.length ? `. Services: ${f.services.join(', ')}` : '') + '.', ''] : []),
    ...(f.folders.length ? ['## Where things are', '', ...f.folders.map(([d, w]) => `- \`${d}/\`: ${w}`), ''] : []),
  ].join('\n')
}

export function agentNotes(root: string): string {
  const f = factsOf(root)
  const map = appMap(root)
  const { settings } = settingsReport(root)
  const next = isNext(root)
  const checks = ['typecheck', 'lint', 'test', 'build'].filter((s) => f.scripts[s])
  return [
    `# Notes for AI coding tools: ${f.title}`, '', 'Made by WhatsThis from the code. Read this before you change anything.', '',
    '## About the person', '', 'The owner builds with AI and may not read code. Explain in simple words what you changed and how to check it. Ask before you delete something, add a paid service or change the database.', '',
    '## The app', '', f.stack.length ? `Made with ${f.stack.join(', ')}. Use what is there. Don't bring in a second tool for the same job.` : '[What it is made with]', ...(f.services.length ? [`Services: ${f.services.join(', ')}.`] : []), '',
    '## Pages', '', ...map.pages.map((p) => `- \`${p.route}\` in \`${p.file}\`${p.parts.length ? `: ${p.parts.slice(0, 8).join(', ')}` : ''}${p.calls.length ? `. Calls ${p.calls.slice(0, 5).map((c) => c.text).join(', ')}` : ''}`), '',
    ...(f.folders.length ? ['## Where things go', '', ...f.folders.map(([d, w]) => `- \`${d}/\`: ${w}`), ''] : []),
    ...(f.ui.length ? ['## Building blocks that are there already', '', `Use these from \`components/ui\` before you make a new one: ${f.ui.join(', ')}.`, ''] : []),
    ...(map.shared.length ? ['## Careful: used on more than one page', '', 'If you change one of these, check every page that uses it.', '', ...map.shared.slice(0, 20).map((s) => `- \`${s}\``), ''] : []),
    '## Rules', '',
    '- Make the smallest change that does the job. Leave files alone that have nothing to do with it.',
    '- Change the file that is there. Don\'t make a second version next to it, like HeaderNew.',
    '- Only use packages from `package.json`. If a new one is really needed, check that it exists and ask first.',
    '- Keys and passwords go in `.env.local`, never in the code.' + (settings.length ? ` Names in use: ${settings.map((s) => `\`${s.name}\``).join(', ')}.` : ''),
    `- ${next ? 'Names that start with `NEXT_PUBLIC_`' : 'Names that start with `VITE_`'} are visible to everyone. Never use them for a secret.`,
    '- Every server call needs three things: something to show while it waits, a message when it fails, and a button that can\'t be pressed twice.',
    ...(checks.length ? [`- When you are done, run ${checks.map((s) => `\`${run(f, s)}\``).join(', ')} and fix what fails.`] : []), '',
  ].join('\n')
}

/** Saves next to your code, but never over something you wrote yourself. */
export function saveNew(root: string, name: string, text: string): string | null {
  const to = path.resolve(root, name)
  if (fs.existsSync(to)) return `${name} is there already, so it was left alone. Pick another name with --out=NAME.md.`
  fs.writeFileSync(to, text)
  return null
}
