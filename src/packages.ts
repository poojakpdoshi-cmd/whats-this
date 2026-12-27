/** Packages your code uses but never lists (AI tools sometimes make these up), and ones nothing seems to use. */
import fs from 'node:fs'
import path from 'node:path'
import { builtinModules } from 'node:module'
import ts from 'typescript'
import { lineIn, openFile, sourceFiles } from './project.js'

export interface PackageNews { missing: { name: string; file: string; line: number; there: boolean }[]; unused: string[] }

const packageOf = (spec: string) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/')
// Started by a tool or by another package, so no import shows them.
const QUIET = /^(server-only|client-only|webpack|core-js|regenerator-runtime|postinstall-postinstall|patch-package|react-is|graphql|@ai-sdk\/provider|react|react-dom|next|typescript|vite|sharp|pg|mysql2|better-sqlite3|sqlite3|prisma|@prisma\/client|tailwindcss|postcss|autoprefixer|serve|whats-this|encoding|ts-node|tsx|nodemon|concurrently)$|^@types\/|eslint|prettier|babel|tailwind|postcss|plugin|preset|loader|swc|husky|vitest|jest|dotenv|fontsource|^@opentelemetry\/|^@next\//

export function packageNews(root: string): PackageNews {
  let pkg: any
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) } catch { return { missing: [], unused: [] } }
  const listed = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(pkg[k] ?? {})))
  const text = (f: string) => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return '' } }
  // Short names of your own: "paths" in tsconfig, "alias" in vite.config, "imports" in package.json.
  const own = new Set([pkg.name, ...Object.keys(pkg.imports ?? {})].filter(Boolean) as string[])
  for (const f of ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json']) for (const m of (/"paths"\s*:\s*\{([^}]*)\}/.exec(text(f))?.[1] ?? '').matchAll(/"([^"]+)"\s*:/g)) own.add(m[1].replace(/\/?\*$/, ''))
  if (/"baseUrl"/.test(text('tsconfig.json') + text('jsconfig.json') + text('tsconfig.app.json'))) for (const d of ['.', 'src']) try { for (const e of fs.readdirSync(path.join(root, d))) own.add(e.replace(/\.\w+$/, '')) } catch { /* no such folder */ }
  const configs = fs.readdirSync(root).filter((f) => /\.(config|rc)\.|rc$|^index\.html$|^vercel\.json$|^components\.json$/.test(f)).map(text).join('\n')
  for (const m of (/alias\s*:\s*[{[]([\s\S]*?)[}\]]/.exec(configs)?.[1] ?? '').matchAll(/['"]?([@~#$\w/-]+)['"]?\s*:/g)) own.add(m[1])

  // What the lock file knows is there, but only because another package asked for it.
  const lock = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock'].map(text).join('\n')
  const locked = (n: string) => ['node_modules/' + n + '"', `\n"${n}@`, `\n${n}@`, `\n  ${n}@`, `\n  '${n}@`, `\n    "${n}"`].some((k) => lock.includes(k))
  const missing: PackageNews['missing'] = []
  const used = new Set<string>()
  let all = configs + JSON.stringify(pkg.scripts ?? {})
  for (const f of sourceFiles(root)) {
    const file = openFile(root, f)
    if (!file) continue
    const visit = (n: ts.Node) => {
      let spec: string | null = null
      if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) spec = (ts.isImportDeclaration(n) && n.importClause?.isTypeOnly) ? null : n.moduleSpecifier.text
      if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || n.expression.getText(file.sf) === 'require') && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) spec = n.arguments[0].text
      if (spec && /^(@[a-z\d~][\w.-]*\/[\w.-]+|[a-z\d][\w.-]*)(\/|$)/i.test(spec)) {
        const name = packageOf(spec)
        used.add(name)
        const mine = [...own].some((o) => spec === o || spec!.startsWith(o.replace(/\/$/, '') + '/'))
        if (!listed.has(name) && !mine && !builtinModules.includes(name) && !/^(server|client)-only$/.test(name) && !/^(node|virtual|bun|https?):/.test(spec) && !missing.some((m) => m.name === name)) missing.push({ name, file: f, line: lineIn(file, n), there: fs.existsSync(path.join(root, 'node_modules', name)) || locked(name) })
      }
      ts.forEachChild(n, visit)
    }
    visit(file.sf)
  }
  // Styles can bring packages in as well.
  const styles = (dir: string, depth = 0): string => { try { return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).map((e) => (e.isDirectory() ? (depth < 5 && !/^(node_modules|dist|build|\..*)$/.test(e.name) ? styles(path.join(dir, e.name), depth + 1) : '') : /\.(css|scss|mdx?)$/.test(e.name) ? text(path.join(dir, e.name)) : '')).join('\n') } catch { return '' } }
  all += styles('.')
  const unused = Object.keys(pkg.dependencies ?? {}).filter((d) => !used.has(d) && !QUIET.test(d) && !all.includes(d))
  // MUI and others need these next to them, without your code naming them.
  const needs = (d: string) => /^@emotion\//.test(d) && Object.keys(pkg.dependencies).some((x) => /^@(mui|chakra-ui|mantine)\//.test(x))
  return { missing, unused: unused.filter((d) => !needs(d)) }
}
