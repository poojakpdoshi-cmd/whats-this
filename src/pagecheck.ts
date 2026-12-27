/** "Do all pages open?": opens every page of the app in a hidden copy, also the ones you are not looking at. */
import { linesOf, openCopy, wait, type CheckOptions } from './check.js'
import type { PageFinding } from './findings.js'

export interface PageInfo { route: string; file: string; match: string }
export interface Visit {
  path: string
  status: number
  lines: string[]
  errors: string[]
  failed: { method: string; url: string; status: number }[]
  /** Where it ended up. */
  end: string
  links: string[]
  pictures: string[]
}

const MISTAKE = /\bNaN\b|\bundefined\b|\[object Object\]|\bInvalid Date\b/
const LOST = /^\W*(404|not found|page not found|oops.{0,20}404)\b|page (could not|couldn't|can't|cannot) be found|page (does not|doesn't) exist/i
const BUSY = /^(loading|please wait|fetching)\b.{0,20}$|^.{0,20}(\.\.\.|…)$/i
/** Opening these can sign you out or change something, so they are left alone. */
const LEAVE = /(^|\/)(log-?out|sign-?out|delete|unsubscribe|callback)(\/|$)/i

/** What one visit means. Pure, so it is easy to test. */
export function judgeVisit(v: Visit): { level: PageFinding['level']; lines: string[] } {
  const bad: string[] = []
  const look: string[] = []
  const same = (p: string) => p.replace(/(.)\/$/, '$1')
  if (!v.lines.length) bad.push('It is empty: people see a blank page.')
  if (v.errors.length) bad.push(`It causes an error: ${v.errors[0]}`)
  else if (v.status >= 500) bad.push(`Your server can't make this page (${v.status}).`)
  const lost = v.lines.length <= 15 ? v.lines.find((l) => LOST.test(l)) : undefined
  if (lost && v.lines.length) bad.push(`It says "${lost}".`)
  const slip = v.lines.find((l) => MISTAKE.test(l))
  if (slip) bad.push(`It shows "${slip}".`)
  for (const f of v.failed.filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i).slice(0, 3)) (f.status >= 500 ? bad : look).push(f.status === 401 || f.status === 403 ? `${f.method} ${f.url} said no (${f.status}). Fine if people have to sign in first.` : `A call to your server went wrong: ${f.method} ${f.url} (${f.status}).`)
  if (v.lines.length && v.lines.every((l) => BUSY.test(l))) look.push(`It stays on "${v.lines[0]}".`)
  if (v.pictures.length) look.push(`${v.pictures.length === 1 ? 'A picture does' : `${v.pictures.length} pictures do`} not load: ${v.pictures.slice(0, 2).join(', ')}`)
  if (!bad.length && !look.length) return { level: 'good', lines: [same(v.end) === same(v.path) ? 'It opens.' : `It sends people on to ${v.end}.`] }
  return { level: bad.length ? 'bad' : 'look', lines: [...bad, ...look] }
}

async function visit(options: CheckOptions, path: string): Promise<Visit> {
  const copy = await openCopy({ ...options, path })
  try {
    const { win, doc, log } = copy
    const t0 = performance.now()
    await copy.settle(200)
    while (!linesOf(doc).length && !log.errors.length && !log.left && performance.now() - t0 < 5000 && !options.signal?.aborted) await wait(100)
    // Next.js shows the page before your code has taken hold of it. Errors come after that.
    await copy.settle(500)
    const own = (href: string) => { try { const u = new URL(href, win.location.href); return u.origin === location.origin ? u.pathname : null } catch { return null } }
    return {
      path, status: copy.status, lines: log.left ? [] : linesOf(doc), errors: [...log.errors], failed: log.failed, end: win.location.pathname,
      links: [...new Set([...doc.querySelectorAll('a[href]')].map((a) => own(a.getAttribute('href')!)).filter((x): x is string => !!x))],
      pictures: [...doc.querySelectorAll('img')].filter((i) => i.complete && !i.naturalWidth && i.getAttribute('src') && i.loading !== 'lazy').map((i) => (i.getAttribute('src') ?? '').slice(0, 60)),
    }
  } finally { copy.remove() }
}

const MAX = 25

export async function allPages(options: CheckOptions, kind: string, pages: PageInfo[], onStep: (text: string) => void): Promise<{ findings: PageFinding[]; skipped: string[] }> {
  const fits = (p: PageInfo, path: string) => new RegExp(p.match, 'i').test(path)
  const open = pages.filter((p) => !/[:[*]/.test(p.route))
  const findings: PageFinding[] = []
  const links = new Map<string, string>()
  const skipped = open.filter((p) => LEAVE.test(p.route)).map((p) => p.route)
  let done = 0
  const go = async (list: { page: PageInfo; path: string }[]) => {
    let next = 0
    await Promise.all([0, 1, 2].map(async () => {
      while (next < list.length && !options.signal?.aborted) {
        const { page, path } = list[next++]
        onStep(`Opening ${path} (${++done})...`)
        let v: Visit
        try { v = await visit(options, path) } catch { v = { path, status: 0, lines: [], errors: ['The page did not open.'], failed: [], end: path, links: [], pictures: [] } }
        for (const l of v.links) if (!links.has(l)) links.set(l, path)
        const j = judgeVisit(v)
        findings.push({ what: `the page ${path}`, ...j, lines: [...j.lines, page.file], problem: j.level === 'good' ? '' : `In my app, the page ${path} (${page.file}) does not work well. ${j.lines.join(' ')}` })
      }
    }))
  }
  const first = open.filter((p) => !LEAVE.test(p.route))
  await go(first.slice(0, MAX).map((page) => ({ page, path: page.route })))
  skipped.push(...first.slice(MAX).map((p) => p.route))
  // "/product/:id" needs a real product. The links on the other pages know some.
  const more: { page: PageInfo; path: string }[] = []
  for (const p of pages.filter((x) => /[:[]/.test(x.route))) {
    const real = [...links.keys()].find((l) => fits(p, l) && !open.some((o) => fits(o, l)) && !LEAVE.test(l))
    if (real) more.push({ page: p, path: real }); else skipped.push(p.route)
  }
  await go(more.slice(0, 10))
  if (kind !== 'single') {
    const real = pages.filter((p) => !/^\/?\*$/.test(p.route))
    for (const [l, from] of links) if (!real.some((p) => fits(p, l)) && !/\.\w{2,5}$|^\/(api|_next)\//.test(l)) findings.push({ level: 'bad', what: `a link to ${l}`, lines: ["It opens a page that doesn't exist.", `Seen on ${from}`], problem: `In my app, a link on ${from} goes to ${l}, but there is no such page. Make the page, or change the link.` })
  }
  const rank = { bad: 0, look: 1, good: 2 }
  return { findings: findings.sort((a, b) => rank[a.level] - rank[b.level] || (a.what < b.what ? -1 : 1)), skipped }
}
