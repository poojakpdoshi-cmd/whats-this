/** "What can be thrown away?": files, functions, packages and pictures that nothing uses, and files that are nearly the same. */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { appMap } from './map.js'
import { packageNews } from './packages.js'
import { lineIn, openFile, pagesOf, sourceFiles } from './project.js'

export interface Leftover { what: string; note: string; file: string; line: number }
export interface LeftoverReport { files: Leftover[]; code: Leftover[]; packages: string[]; twins: { a: string; b: string; same: number }[]; pictures: { file: string; kb: number }[]; lines: number }

/** Names that Next.js and other tools look for by themselves. */
const SPECIAL = /^(default|metadata|viewport|revalidate|dynamic|dynamicParams|runtime|preferredRegion|maxDuration|fetchCache|config|middleware|proxy|register|GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|generate\w+|getServerSideProps|getStaticProps|getStaticPaths|loader|action|meta|links|handler|size|contentType|alt)$/
const usefulLines = (text: string) => [...new Set(text.split('\n').map((l) => l.trim()).filter((l) => l.length > 6 && !/^(import|export \{|\/\/|\*)/.test(l)))]

export function leftovers(root: string): LeftoverReport {
  const all = sourceFiles(root)
  const map = appMap(root)
  const unusedFiles = new Set(map.unused)
  const count = (f: string) => openFile(root, f)?.sf.text.split('\n').length ?? 0
  const files: Leftover[] = map.unused.map((f) => ({ what: f.split('/').pop()!, note: `${count(f)} lines, and no page uses it`, file: f, line: 1 }))

  // Every name that some file brings in from another.
  const wanted = new Set<string>()
  let everything = '' // "import * as x" and barrels: then any name may be used
  for (const f of all) {
    const info = openFile(root, f)
    if (!info || unusedFiles.has(f)) continue
    everything += info.sf.text
    for (const st of info.sf.statements) {
      if (ts.isImportDeclaration(st) && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) for (const e of st.importClause.namedBindings.elements) wanted.add((e.propertyName ?? e.name).text)
      if (ts.isExportDeclaration(st) && st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) for (const e of st.exportClause.elements) wanted.add((e.propertyName ?? e.name).text)
    }
  }
  // const { Chart } = await import('./Chart'), and lazy(() => import('./Chart').then((m) => m.Chart))
  for (const m of everything.matchAll(/\{([^{}]*)\}\s*=\s*await import\(/g)) for (const n of m[1].split(',')) wanted.add(n.split(':')[0].trim())
  for (const m of everything.matchAll(/import\([^)]*\)\s*\.then\([^;\n]{0,80}?\.(\w+)/g)) wanted.add(m[1])
  const starred = /import \* as|export \* from/.test(everything)
  // Pages and the first file are started by the router or the page itself.
  const starts = new Set([...pagesOf(root, all).pages.map((p) => p.file), ...all.filter((f) => /^(src\/)?(App|main|index)\.[jt]sx?$/i.test(f))])
  const code: Leftover[] = []
  for (const f of all) {
    if (unusedFiles.has(f) || /(^|\/)ui\//.test(f) || /^(scripts|server|api|functions|supabase|prisma)\//.test(f)) continue
    const info = openFile(root, f)
    if (!info) continue
    // A box of parts like shadcn's: you take what you need, the rest is not litter.
    const offered = [...info.sf.text.matchAll(/^export (?:const|function) ([A-Z]\w*)|^\s{2}([A-Z]\w*),?$/gm)].map((m) => m[1] ?? m[2])
    if (offered.length >= 5 && offered.some((n) => wanted.has(n))) continue
    const uses = (name: string) => (info.sf.text.match(new RegExp(`(?<![\\w$]|(?<!\\.\\.)\\.)${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))?.length ?? 0) > 1
    for (const st of info.sf.statements) {
      const names: [string, ts.Node, string][] = []
      if (ts.isFunctionDeclaration(st) && st.name) names.push([st.name.text, st, /^[A-Z]/.test(st.name.text) ? 'part of the page' : 'function'])
      if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer))) names.push([d.name.text, st, /^[A-Z]/.test(d.name.text) ? 'part of the page' : 'function'])
      const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) ?? [] : []
      const exported = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) continue
      for (const [name, node, kind] of names) {
        if (SPECIAL.test(name) || uses(name) || (exported && (starts.has(f) || wanted.has(name) || (starred && new RegExp(`\\.${name}\\b`).test(everything)) || /export \* from/.test(everything)))) continue
        code.push({ what: name, note: `a ${kind} that nothing uses, ${node.getText(info.sf).split('\n').length} lines`, file: f, line: lineIn(info, node) })
      }
    }
  }

  // --- nearly the same file twice: Header.tsx and HeaderNew.tsx ---
  const bodies = all.filter((f) => !/(^|\/)ui\/|icons?\b|(^|\/)svgs?\//i.test(f)).map((f) => ({ f, lines: usefulLines(openFile(root, f)?.sf.text ?? '') })).filter((x) => x.lines.length >= 12).slice(0, 400)
  const twins: LeftoverReport['twins'] = []
  for (let i = 0; i < bodies.length; i++) {
    const set = new Set(bodies[i].lines)
    for (let j = i + 1; j < bodies.length; j++) {
      const [x, y] = [bodies[i].lines.length, bodies[j].lines.length]
      if (Math.min(x, y) / Math.max(x, y) < 0.6) continue
      const both = bodies[j].lines.filter((l) => set.has(l)).length
      const same = both / Math.max(x, y)
      if (same >= 0.7) twins.push({ a: bodies[i].f, b: bodies[j].f, same: Math.round(same * 100) })
    }
  }

  // --- big files in public/ that no code names ---
  const texts = (dir: string, depth = 0): string => { try { return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).map((e) => (e.isDirectory() ? (depth < 6 && !/^(node_modules|dist|build|public|\..*)$/.test(e.name) ? texts(`${dir}/${e.name}`, depth + 1) : '') : /\.(css|scss|html|json|mdx?|[cm]?[jt]sx?)$/.test(e.name) && !/lock/.test(e.name) ? fs.readFileSync(path.join(root, dir, e.name), 'utf8') : '')).join('\n') } catch { return '' } }
  const pictures: LeftoverReport['pictures'] = []
  const pub: [string, number][] = []
  const look = (dir: string, depth: number) => { try { for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) { const rel = `${dir}/${e.name}`; if (e.isDirectory()) { if (depth < 5) look(rel, depth + 1) } else if (/\.(png|jpe?g|gif|webp|avif|svg|bmp|mp4|webm|mov|mp3|wav|pdf|ttf|otf|woff2?)$/i.test(e.name)) { const size = fs.statSync(path.join(root, rel)).size; if (size > 50_000) pub.push([rel, size]) } } } catch { /* no public folder */ } }
  look('public', 0)
  if (pub.length) { const t = texts('.'); for (const [f, size] of pub) if (!t.includes(path.posix.basename(f)) && !/(^|\/)(favicon|og|icon|apple-touch)/.test(f)) pictures.push({ file: f, kb: Math.round(size / 1000) }) }

  return { files, code, packages: packageNews(root).unused, twins: twins.sort((a, b) => b.same - a.same).slice(0, 10), pictures: pictures.sort((a, b) => b.kb - a.kb), lines: files.reduce((n, f) => n + count(f.file), 0) }
}

export const leftoverCount = (r: LeftoverReport) => r.files.length + r.code.length + r.packages.length + r.twins.length + r.pictures.length
export const leftoverHeadline = (r: LeftoverReport) => { const n = leftoverCount(r); return n ? `${n} thing${n === 1 ? '' : 's'} may be left over` : 'Nothing left over' }

/** One block per kind, for the panel, the terminal and the report. */
export function leftoverBlocks(r: LeftoverReport): { title: string; lines: string[] }[] {
  return [
    { title: 'Files no page uses', lines: r.files.map((f) => `${f.file}: ${f.note}`) },
    { title: 'Code nothing calls', lines: r.code.map((c) => `${c.what}: ${c.note} (${c.file}, line ${c.line})`) },
    { title: 'Files that are nearly the same', lines: r.twins.map((t) => `${t.a} and ${t.b}: ${t.same}% the same. Your AI may change one and forget the other.`) },
    { title: 'Packages nothing seems to use', lines: r.packages },
    { title: 'Pictures and other files nothing shows', lines: r.pictures.map((p) => `${p.file}: ${p.kb >= 1000 ? `${(p.kb / 1000).toFixed(1)} MB` : `${p.kb} KB`}`) },
  ].filter((b) => b.lines.length)
}
export const leftoverText = (r: LeftoverReport) => [leftoverHeadline(r) + '.', ...leftoverBlocks(r).flatMap((b) => ['', b.title + ':', ...b.lines.map((l) => `  - ${l}`)]), ...(leftoverCount(r) ? ['', 'Check before you delete: code that is started in an unusual way can look unused.'] : [])].join('\n')
export const leftoverPrompt = (r: LeftoverReport) => ['These may be left over in my app. For each one, check yourself that nothing uses it, also by name in text. Then remove only what is really unused, in small steps, and make sure that the app still builds after each. If you are not sure about one, leave it and tell me.', ...leftoverBlocks(r).map((b) => `${b.title}:\n${b.lines.map((l) => `- ${l}`).join('\n')}`), 'At the end, tell me in simple words what you removed.'].join('\n\n')
