/** "What else uses this?": the pages and files that change along when you change one part. */
import { filesBehind, openFile, pagesOf, sourceFiles, elementsIn } from './project.js'

export interface Uses { file: string; component: string; pages: string[]; everywhere: boolean; places: { file: string; line: number }[] }

export function usesOf(root: string, loc: string): Uses | null {
  const m = /^(.*):(\d+):(\d+)$/.exec(loc)
  const file = m && openFile(root, m[1])
  if (!m || !file) return null
  const rel = file.rel
  const component = elementsIn(file).find((e) => e.loc === `${rel}:${m[2]}:${m[3]}`)?.component ?? ''
  const files = sourceFiles(root)
  const { pages } = pagesOf(root, files)
  const pageFiles = new Set(pages.map((p) => p.file))
  // The file with the routes brings in every page, so "through a page file" doesn't count.
  const reaches = (start: string) => {
    const seen = new Set([start])
    for (const f of seen) { if (f !== start && pageFiles.has(f)) continue; for (const x of behindOne(root, f)) seen.add(x) }
    return seen.has(rel)
  }
  const on = pages.filter((p) => p.file === rel || reaches(p.file)).map((p) => p.route)
  const layout = files.filter((f) => /^(src\/)?app\/(.*\/)?layout\.[jt]sx?$|(^|\/)_app\.[jt]sx?$/.test(f)).some((f) => f === rel || filesBehind(root, f).includes(rel))
  const places: Uses['places'] = []
  if (component) for (const f of files) { const info = openFile(root, f); if (info?.sf.text.includes(`<${component}`)) for (const e of elementsIn(info)) if (e.tag === component) places.push({ file: f, line: e.line }) }
  return { file: rel, component, pages: on, everywhere: layout, places }
}

/** Only the files that this one names itself. */
function behindOne(root: string, f: string): string[] { return filesBehind(root, f, 1) }

export function usesLines(u: Uses): string[] {
  const out: string[] = []
  const list = (l: string[]) => l.slice(0, 6).join(', ') + (l.length > 6 ? ` and ${l.length - 6} more` : '')
  if (u.everywhere) out.push('It is part of the frame around your pages, so a change shows on every page.')
  else if (u.pages.length > 1) out.push(`It shows on ${u.pages.length} pages: ${list(u.pages)}. A change shows on all of them.`)
  else if (u.pages.length === 1) out.push(`Only the page ${u.pages[0]} uses it.`)
  else out.push('WhatsThis found no page that uses it.')
  if (u.component && u.places.length > 1) out.push(`The part it belongs to, ${u.component}, is used in ${u.places.length} places: ${list(u.places.map((p) => `${p.file.split('/').pop()}, line ${p.line}`))}.`)
  return out
}
