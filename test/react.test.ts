import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { transformSync } from 'esbuild'
import { tagJsx } from '../src/tag'

// The same component, tagged and compiled, rendered by React 19 and React 18.
const source = [
  'function PayButton({ total }) {',
  '  return <button className="pay">Pay {total}</button>',
  '}',
  'function App() {',
  '  return <main><h1>Checkout</h1><PayButton total={140} /></main>',
  '}',
].join('\n')

function render(requireFrom: string) {
  const req = createRequire(requireFrom)
  const React = req('react')
  const { renderToStaticMarkup } = req('react-dom/server')
  const tagged = tagJsx(source, '/proj/src/App.jsx', { root: '/proj' })!.code
  const js = transformSync(tagged, { loader: 'jsx', jsx: 'transform', jsxFactory: 'React.createElement' }).code + '\nreturn App'
  const App = new Function('React', js)(React)
  return { version: React.version as string, html: renderToStaticMarkup(React.createElement(App)) }
}

const expected = [
  '<main data-wt-loc="src/App.jsx:5:10">',
  '<h1 data-wt-loc="src/App.jsx:5:16">Checkout</h1>',
  '<button data-wt-loc="src/App.jsx:2:10" class="pay">',
]

describe('locations reach the DOM', () => {
  it('React 19', () => {
    const { version, html } = render(import.meta.url)
    expect(version.startsWith('19.')).toBe(true)
    for (const e of expected) expect(html).toContain(e)
  })

  it('React 18', () => {
    const { version, html } = render(new URL('./react18/package.json', import.meta.url).href)
    expect(version.startsWith('18.')).toBe(true)
    for (const e of expected) expect(html).toContain(e)
  })
})
