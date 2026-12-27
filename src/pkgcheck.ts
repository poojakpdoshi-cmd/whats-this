/** "Is this package real?": AI tools make up package names, and bad people register them. Only the name goes to npm. */
export interface PackageVerdict { name: string; level: 'good' | 'look' | 'bad'; title: string; lines: string[] }

const KNOWN = 'react react-dom next vite express axios lodash zod zustand clsx tailwindcss tailwind-merge typescript eslint prettier framer-motion lucide-react react-router react-router-dom react-hook-form react-icons date-fns dayjs moment uuid nanoid dotenv cors stripe openai prisma drizzle-orm mongoose mongodb firebase supabase nodemailer resend jsonwebtoken bcrypt bcryptjs socket.io three recharts chart.js react-query swr redux sonner sharp multer cheerio puppeteer playwright vitest jest webpack chalk commander'.split(' ')
/** One letter off, or two swapped. */
export function near(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [x, y] = [a.slice(i), b.slice(i)]
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
}
/** "npm i -D foo@latest" and "import x from 'foo/bar'" both mean foo. */
export function packageName(raw: string): string | null {
  const quoted = /from\s+['"]([^'"]+)/.exec(raw)?.[1] ?? /(?:import|require)\s*\(?\s*['"]([^'"]+)/.exec(raw)?.[1]
  const word = quoted ?? raw.trim().split(/\s+/).filter((w) => !/^(npm|pnpm|yarn|bun|npx|bunx|i|install|add|dlx|\$|-.*)$/.test(w))[0] ?? ''
  const m = /^(@[a-z\d][\w.-]*\/[a-z\d][\w.-]*|[a-z\d][\w.-]*)(?:[@/].*)?$/i.exec(word)
  return m && m[1].length <= 214 ? m[1].toLowerCase() : null
}

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>
export async function packageCheck(raw: string, get: Fetch = fetch, now = Date.now()): Promise<PackageVerdict> {
  const name = packageName(raw)
  if (!name) return { name: raw.slice(0, 60), level: 'look', title: 'That is not a package name', lines: ['Type just the name, like: zustand'] }
  const path = name.replace('/', '%2F')
  const ask = (url: string) => get(url, { signal: AbortSignal.timeout(8000) })
  const twin = KNOWN.find((k) => near(name, k))
  try {
    const [latest, week] = await Promise.all([ask(`https://registry.npmjs.org/${path}/latest`), ask(`https://api.npmjs.org/downloads/point/last-week/${name}`).catch(() => null)])
    if (latest.status === 404) return { name, level: 'bad', title: `"${name}" does not exist`, lines: ['npm has no package with that name. Your AI probably made it up. Ask it for one that is real and well known.', ...(twin ? [`Did it mean "${twin}"?`] : [])] }
    if (!latest.ok) throw new Error(String(latest.status))
    const p = await latest.json()
    const count = week?.ok ? Number((await week.json()).downloads) : NaN
    const lines: string[] = []
    let level: PackageVerdict['level'] = 'good'
    const worse = (l: PackageVerdict['level'], line: string) => { if (l === 'bad' || level === 'good') level = l; lines.push(line) }
    if (p.description) lines.push(`It says about itself: ${String(p.description).slice(0, 160)}`)
    const unknown = Number.isNaN(count)
    if (!unknown) lines.push(`Downloaded ${count.toLocaleString('en-US')} times last week.`)
    if (p.deprecated) worse('look', 'Its makers say: do not use this any more. Ask your AI for what took its place.')
    if (!(count >= 1000)) {
      const full = await ask(`https://registry.npmjs.org/${path}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      const days = full?.time?.created ? Math.floor((now - Date.parse(full.time.created)) / 86_400_000) : null
      if (days !== null && days < 60) worse('bad', `It is only ${days} day${days === 1 ? '' : 's'} old and hardly anyone uses it. Fake packages look like this. Leave it, unless you know who made it.`)
      else if (count < 1000) worse('look', 'Few people use it. Ask your AI if a well-known package can do the same.')
      if (twin) worse('bad', `Its name is almost "${twin}", which is well known. That is a common trick. Did you mean "${twin}"?`)
    }
    if (unknown && level === 'good') lines.push('WhatsThis couldn\'t see how many people use it.')
    if (p.scripts && ['preinstall', 'install', 'postinstall'].some((s) => p.scripts[s]) && !(count >= 100_000)) worse('look', 'It runs code on your computer while it installs.')
    return { name, level, title: level === 'good' ? `"${name}" is real${unknown ? '' : ' and well used'}` : level === 'look' ? `"${name}" is real, but look twice` : `Better not install "${name}"`, lines }
  } catch {
    return { name, level: 'look', title: `Couldn't ask npm about "${name}"`, lines: ['Are you online? You can also look it up on npmjs.com.'] }
  }
}
export const packageText = (v: PackageVerdict) => [`${v.level === 'good' ? '✓' : v.level === 'look' ? '!' : '✗'} ${v.title}`, ...v.lines.map((l) => `  ${l}`)].join('\n')
