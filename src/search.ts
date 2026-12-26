/** "Where is the pay button?": finds the part of the page and the code behind ordinary words. */
import ts from 'typescript'
import { attrOf, attrText, elementsIn, lineIn, openFile, sourceFiles, wordsIn } from './project.js'
import { tourLine } from './trace.js'

export interface SearchHit { what: string; does: string; loc: string; file: string; line: number; score: number }

/** Words people use for the same thing, a few in Hinglish too. */
const SAME = [
  ['login', 'signin', 'log', 'sign', 'auth'], ['logout', 'signout'], ['register', 'signup', 'join'],
  ['pay', 'payment', 'checkout', 'buy', 'order', 'purchase', 'kharid', 'paisa'], ['delete', 'remove', 'trash', 'bin', 'clear', 'empty', 'hata', 'hatao'],
  ['picture', 'image', 'photo', 'img', 'logo', 'avatar', 'banner', 'tasveer'], ['menu', 'nav', 'navbar', 'navigation', 'sidebar'],
  ['top', 'header', 'topbar'], ['bottom', 'footer'], ['box', 'input', 'field', 'textarea', 'form'], ['cart', 'basket', 'bag'],
  ['total', 'price', 'cost', 'amount', 'sum', 'subtotal', 'daam'], ['search', 'find', 'filter', 'khoj', 'dhundo'], ['save', 'submit', 'send', 'bhejo'],
  ['popup', 'modal', 'dialog', 'drawer', 'sheet', 'toast'], ['message', 'chat', 'contact', 'feedback', 'email', 'newsletter', 'subscribe'],
  ['title', 'heading', 'headline', 'h1', 'h2'], ['dark', 'light', 'theme', 'color', 'colour', 'rang'], ['settings', 'profile', 'account', 'preferences'],
  ['list', 'table', 'items', 'products', 'cards'], ['button', 'btn'], ['link', 'url'], ['error', 'fail', 'warning'], ['loading', 'spinner', 'wait'],
]
const STOP = new Set('a an the is are was of to in on for and or it its my me that this where what which who how does do did when i you we page part thing code app file find show says say with from at by kahan hai ka ki ke wala wali'.split(' '))
const KIND: Record<string, string> = { button: 'button', a: 'link', link: 'link', navlink: 'link', input: 'input box field', textarea: 'box input', select: 'dropdown', img: 'picture image', image: 'picture image', nav: 'menu nav', header: 'header top', footer: 'footer bottom', form: 'form', h1: 'title heading', h2: 'heading title', dialog: 'popup', table: 'table list', ul: 'list' }
const NAMES: Record<string, string> = { button: 'a button', a: 'a link', link: 'a link', navlink: 'a link', input: 'a box to type in', textarea: 'a text box', select: 'a dropdown', img: 'a picture', image: 'a picture', nav: 'the menu', header: 'the top part', footer: 'the bottom part', form: 'a form', h1: 'a heading', h2: 'a heading', h3: 'a heading', p: 'a paragraph', span: 'a piece of text', li: 'an item in a list', table: 'a table', ul: 'a list' }

/** "handleAddToCart" -> handle add to cart. */
export const splitWords = (s: string): string[] => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d\u0900-\u097f]+/).filter(Boolean)
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w)

export function queryWords(query: string): string[][] {
  const words = splitWords(query.replace(/log\s+(in|out)/gi, 'log$1').replace(/sign\s+(in|up|out)/gi, 'sign$1').replace(/pop[\s-]up/gi, 'popup'))
  const main = words.filter((w) => !STOP.has(w))
  return (main.length ? main : words).slice(0, 8).map((w) => [...new Set([w, ...SAME.filter((g) => g.includes(w)).flat()])])
}

/** 3 for the word itself, 1 for a word that means the same. */
function match(groups: string[][], have: string[]): number[] {
  const set = new Set([...have, ...have.map(stem)])
  return groups.map((g) => (set.has(g[0]) || set.has(stem(g[0])) ? 3 : g.slice(1).some((w) => set.has(w) || set.has(stem(w))) ? 1 : 0))
}

export function whereIs(root: string, query: string, limit = 6): SearchHit[] {
  const groups = queryWords(query)
  if (!groups.length) return []
  const hits: SearchHit[] = []
  const add = (parts: [string[], number][], hit: Omit<SearchHit, 'score' | 'does'>) => {
    let total = 0
    let found = 0
    for (let i = 0; i < groups.length; i++) {
      const best = Math.max(...parts.map(([words, weight]) => match([groups[i]], words)[0] * weight))
      if (best) found++
      total += best
    }
    if (found) hits.push({ ...hit, does: '', score: total * (found / groups.length) ** 2 })
  }
  for (const f of sourceFiles(root)) {
    const file = openFile(root, f)
    if (!file) continue
    const fileWords = splitWords(f.split('/').pop()!.replace(/\.\w+$/, ''))
    for (const { el, tag, loc, line, component } of elementsIn(file)) {
      const name = tag.split('.').pop()!.toLowerCase()
      const words = ts.isJsxOpeningElement(el) ? wordsIn(el.parent) : ''
      const label = [words, ...['aria-label', 'placeholder', 'alt', 'title', 'label', 'name'].map((a) => attrText(el, a) ?? '')].filter(Boolean).join(' ')
      const looks = ['className', 'id', 'href', 'to', 'type'].map((a) => attrText(el, a) ?? '').join(' ')
      const runs = ['onClick', 'onSubmit', 'onChange', 'action'].map((a) => attrOf(el, a)?.initializer?.getText(file.sf) ?? '').join(' ').slice(0, 200)
      const usable = !!runs.trim() || /^(button|a|link|navlink|input|textarea|select|form)$/.test(name)
      // A big box contains every word on the page. The small thing in it is what was meant.
      const size = 1 / (1 + words.length / 90)
      const own = /^[A-Z]/.test(tag) && !NAMES[name] && !KIND[name]
      if (!usable && !label && !KIND[name] && !own) continue
      add([[splitWords(label), 2 * size], [splitWords(KIND[name] ?? (/button/.test(name) ? 'button' : '')), 1], [splitWords(runs), 1.2], [splitWords(looks), 0.5], [splitWords(component), 0.7], [splitWords(tag), own ? 1.6 : 0.5], [fileWords, 0.5]],
        { what: `${NAMES[name] ?? (/button/.test(name) ? 'a button' : own ? `the ${tag} part` : 'a part of the page')}${label && label.length < 60 ? ` that says "${label.replace(/\s*\(\)/g, '').slice(0, 50)}"` : ''}${component ? ` in ${component}` : ''}`, loc, file: f, line })
    }
    // Functions, for questions like "where is the total worked out?"
    const visit = (n: ts.Node) => {
      const name = ts.isFunctionDeclaration(n) ? n.name?.text : ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) ? n.name.text : undefined
      if (name) add([[splitWords(name), 1.5], [fileWords, 0.5]], { what: /^[A-Z]/.test(name) ? `the ${name} part of the page` : `the code called "${name}"`, loc: '', file: f, line: lineIn(file, n) })
      ts.forEachChild(n, visit)
    }
    visit(file.sf)
  }
  const best = hits.sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : 1))
  const top = best[0]?.score ?? 0
  const out: SearchHit[] = []
  for (const h of best) {
    if (h.score < top * 0.35 || out.length >= limit) break
    if (out.some((o) => o.file === h.file && Math.abs(o.line - h.line) < 1)) continue
    out.push({ ...h, does: h.loc ? tourLine(root, h.loc) ?? '' : '' })
  }
  return out
}

export const hitsText = (hits: SearchHit[]) => hits.length ? hits.map((h, i) => `${i + 1}. ${h.what[0].toUpperCase()}${h.what.slice(1)}\n   ${h.file}, line ${h.line}${h.does && h.does !== 'Nothing runs when you use it.' ? `\n   ${h.does}` : ''}`).join('\n') : 'Nothing matches those words. Try the words you see on the page, like "pay button".'
