/** A map of your app: each page, the parts on it, and the data and server calls behind it. */
import fs from 'node:fs'
import path from 'node:path'
import { elementsIn, filesBehind, openFile, pagesOf, sourceFiles, type Page } from './project.js'
import { fileSteps } from './trace.js'

export interface MapPage extends Page {
  /** Your own components used on this page. */
  parts: string[]
  files: string[]
  /** "GET /api/orders", with the file it is in. */
  calls: { text: string; file: string }[]
  data: { text: string; file: string }[]
}
export interface AppMap { pages: MapPage[]; shared: string[]; unused: string[] }

const CALL = /: (GET|POST|PUT|PATCH|DELETE) (.+)$/
const TABLE = /(reads|counts|adds|saves|changes|deletes)\b.*"([^"]+)" table/

const VERB: Record<string, string> = { adds: 'adds to', saves: 'saves in', deletes: 'deletes from', counts: 'counts rows in' }

export function appMap(root: string): AppMap {
  const files = sourceFiles(root)
  const { pages } = pagesOf(root, files)
  const used = new Map<string, number>()
  const seen = new Set<string>()
  // With a router, the file that lists the routes imports every page. That is not what is *on* a page.
  const pageFiles = new Set(pages.map((p) => p.file))
  const out = pages.map((p): MapPage => {
    const behind = filesBehind(root, p.file).filter((f) => f === p.file || !pageFiles.has(f))
    const parts = new Set<string>()
    const calls = new Map<string, string>()
    const data = new Map<string, string>()
    for (const f of behind) {
      seen.add(f)
      used.set(f, (used.get(f) ?? 0) + 1)
      const info = openFile(root, f)
      if (!info) continue
      if (!/(^|\/)ui\//.test(f)) for (const e of elementsIn(info)) if (/^[A-Z]\w*$/.test(e.tag) && fileDefines(root, behind, e.tag)) parts.add(e.tag)
      for (const s of fileSteps(root, f, /(^|\/)(route|actions?)\.[jt]s$/.test(f))) {
        // What a called function does is listed with the file that holds it.
        if (s.depth) continue
        const call = s.kind === 'network' && CALL.exec(s.text)
        if (call) calls.set(`${call[1]} ${call[2]}`, f)
        const table = s.kind === 'database' && TABLE.exec(s.text)
        if (table) data.set(`${VERB[table[1]] ?? table[1]} the "${table[2]}" table`, f)
        if (s.kind === 'storage' && s.where) data.set(`saves in ${s.where}`, f)
      }
    }
    const list = (m: Map<string, string>) => [...m].map(([text, file]) => ({ text, file })).sort((a, b) => (a.text < b.text ? -1 : 1))
    return { ...p, parts: [...parts].sort(), files: behind, calls: list(calls), data: list(data) }
  })
  // Files that nothing seems to use. Entry files and special Next.js files are started by the tools themselves.
  const special = /(^|\/)(main|index|route|layout|loading|error|not-found|template|default|middleware|proxy|instrumentation|instrumentation-client|global-error|opengraph-image|icon|sitemap|robots|manifest|_app|_document|_error|404|500|vite-env)\.[jt]sx?$|(^|\/)pages\/api\/|(^|\/)app\/(.*\/)?page\.[jt]sx?$|(^|\/)(scripts|server|backend|api|functions|supabase|prisma|drizzle|migrations)\/|(^|\/)(migrate|seed)\.[jt]s$/
  // Named in package.json, index.html or a settings file: started from there.
  const named = started(root)
  const every = [...files.filter((f) => special.test(f) || named.includes(f)), ...pages.map((p) => p.file)]
  const reached = new Set(every.flatMap((f) => filesBehind(root, f, 5000, true)))
  return {
    pages: out,
    shared: [...used].filter(([f, n]) => n > 1 && !/(^|\/)ui\//.test(f)).map(([f]) => f).sort(),
    unused: pages.length ? files.filter((f) => !seen.has(f) && !reached.has(f) && !/(^|\/)ui\//.test(f)) : [],
  }
}

function started(root: string): string {
  try { return fs.readdirSync(root).filter((f) => /^package\.json$|^index\.html$|\.config\.[cm]?[jt]s$/.test(f)).map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n') } catch { return '' }
}

const definesCache = new WeakMap<object, Set<string>>()
function fileDefines(root: string, files: string[], name: string): boolean {
  return files.some((f) => {
    if (/(^|\/)ui\//.test(f)) return false
    const info = openFile(root, f)
    if (!info) return false
    let names = definesCache.get(info)
    if (!names) definesCache.set(info, (names = new Set([...info.sf.text.matchAll(/(?:function|const|class)\s+([A-Z]\w*)/g)].map((m) => m[1]))))
    return names.has(name)
  })
}

export function mapMarkdown(map: AppMap, name = 'my app'): string {
  const out = [`# Map of ${name}`, '', `${map.pages.length} page${map.pages.length === 1 ? '' : 's'}. Made by WhatsThis from the code.`]
  for (const p of map.pages) {
    out.push('', `## ${p.route}`, '', `Code: \`${p.file}\``)
    if (p.parts.length) out.push('', `Parts on it: ${p.parts.join(', ')}`)
    if (p.calls.length) out.push('', 'Talks to a server:', ...p.calls.map((c) => `- ${c.text} (\`${c.file}\`)`))
    if (p.data.length) out.push('', 'Data:', ...p.data.map((c) => `- ${c.text} (\`${c.file}\`)`))
    if (!p.calls.length && !p.data.length) out.push('', 'No server calls or saved data found.')
  }
  if (map.shared.length) out.push('', '## Used on more than one page', '', 'A change here shows up in several places:', ...map.shared.map((f) => `- \`${f}\``))
  if (map.unused.length) out.push('', '## Maybe not used', '', 'WhatsThis found nothing that uses these. Check before you delete one:', ...map.unused.map((f) => `- \`${f}\``))
  return out.join('\n') + '\n'
}
