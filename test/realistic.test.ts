import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { traceElement } from '../src/trace'
import { tagJsx } from '../src/tag'
import { riskChecks } from '../src/explain'

// A shop like the ones AI app builders make: TypeScript, React Router, a shadcn-style
// ui/button, a cart context with a useCart hook, a zustand store and a modal form.
const root = fileURLToPath(new URL('./fixtures/shop', import.meta.url))

/** The location WhatsThis would tag for the first JSX tag that starts with `snippet`. */
function loc(file: string, snippet: string): string {
  const lines = fs.readFileSync(`${root}/${file}`, 'utf8').split('\n')
  const i = lines.findIndex((l) => l.includes(snippet))
  if (i < 0) throw new Error(`${snippet} not in ${file}`)
  return `${file}:${i + 1}:${lines[i].indexOf(snippet) + 1}`
}
const texts = (l: string) => traceElement(root, l)!.handlers.map((h) => [h.event, ...h.steps.map((s) => s.text)])

describe('a realistic AI-built shop', () => {
  it('tags <Button> where it is used, so the click lands in ProductCard, not in ui/button', () => {
    const src = fs.readFileSync(`${root}/src/components/ProductCard.tsx`, 'utf8')
    const out = tagJsx(src, `${root}/src/components/ProductCard.tsx`, { root })!.code
    expect(out).toContain(`<Button data-wt-loc="${loc('src/components/ProductCard.tsx', '<Button className="add"')}"`)
    const ui = tagJsx(fs.readFileSync(`${root}/src/components/ui/button.tsx`, 'utf8'), `${root}/src/components/ui/button.tsx`, { root })!.code
    // Inside the ui component the tag comes before {...props}, so the outer one wins in the page.
    expect(ui).toMatch(/<button data-wt-loc="src\/components\/ui\/button.tsx:\d+:\d+" ref=\{ref\}.*\{\.\.\.props\} \/>/)
  })

  it('follows "Add to cart" into the useCart hook and the cart context', () => {
    const l = loc('src/components/ProductCard.tsx', '<Button className="add"')
    expect(texts(l)).toEqual([[
      'When you click it',
      `Your app runs a small function written right here (components/ProductCard.tsx, line ${l.split(':')[1]}).`,
      'It runs addItem, which comes from useCart (context/CartContext.tsx, line 16).',
      'That updates what you see on screen by changing "items".',
      `That saves "cart" in this browser's storage.`,
    ]])
    expect(traceElement(root, l)!.files).toEqual(['src/components/ProductCard.tsx', 'src/context/CartContext.tsx'])
  })

  it('follows the heart button into the zustand store', () => {
    expect(texts(loc('src/components/ProductCard.tsx', '<Button className="wish"'))[0].slice(2)).toEqual([
      'It runs toggle, which comes from useWishlist (store/useWishlist.ts, line 7).',
      'That updates data shared across your app, so every part that shows it changes.',
    ])
  })

  it('explains a submit button inside a form, even with no onClick of its own', () => {
    expect(texts(loc('src/components/SignupDialog.tsx', '<Button type="submit"'))).toEqual([[
      'When you click it, it sends the form',
      'Your app runs handleSubmit (components/SignupDialog.tsx, line 10).',
      'It stops the browser from doing its usual thing (like reloading the page when a form is sent).',
      'It sends data to a server: POST /api/signup',
      'It updates what you see on screen by changing "done".',
    ]])
  })

  it('explains a router link and a function passed straight from a hook', () => {
    expect(texts(loc('src/pages/Home.tsx', '<Link to="/cart"'))).toEqual([['When you click it', 'It takes you to another page: /cart']])
    expect(texts(loc('src/pages/Cart.tsx', '<Button className="clear"'))).toEqual([[
      'When you click it',
      'Your app runs clearCart, which comes from useCart (context/CartContext.tsx, line 24).',
      'It updates what you see on screen by changing "items".',
      `It removes "cart" from this browser's storage.`,
    ]])
  })

  it('warns that the sign-up form can be sent twice, but sees that it checks the answer', () => {
    const risks = riskChecks(root, traceElement(root, loc('src/components/SignupDialog.tsx', '<Button type="submit"'))!)
    expect(risks[0]).toMatch(/^You can tap it again while it's still working/)
    expect(risks).toContain('If the server fails, nothing tells the person using your app. The app may just look stuck.')
    expect(risks.some((r) => r.includes("doesn't check whether the server said yes"))).toBe(false) // it checks res.ok
  })

  it('does not warn about double taps for a quick, local action', () => {
    expect(riskChecks(root, traceElement(root, loc('src/components/ProductCard.tsx', '<Button className="add"'))!)).toEqual([])
  })
})
