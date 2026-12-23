import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { traceElement } from '../src/trace'
import { tagJsx } from '../src/tag'

// Real shadcn/ui pieces: Radix Slot (asChild) and Dialog, class-variance-authority, Tailwind v4.
const root = fileURLToPath(new URL('./fixtures/radix', import.meta.url))
function loc(snippet: string): string {
  const lines = fs.readFileSync(`${root}/src/App.tsx`, 'utf8').split('\n')
  const i = lines.findIndex((l) => l.includes(snippet))
  return `src/App.tsx:${i + 1}:${lines[i].indexOf(snippet) + 1}`
}
const texts = (snippet: string) => traceElement(root, loc(snippet))!.handlers.map((h) => [h.event, ...h.steps.map((s) => s.text)])

describe('real shadcn/ui and Radix', () => {
  it('a Button inside a DialogTrigger opens the pop-up, and one inside DialogClose closes it', () => {
    expect(texts('<Button className="edit"')).toEqual([['When you click it', 'It opens a pop-up window.']])
    expect(texts('<Button variant="outline" className="cancel"')).toEqual([['When you click it', 'It closes a pop-up window.']])
  })
  it('a Button with asChild around a link explains the link', () => {
    expect(texts('<a href="https://example.com/help"')).toEqual([['When you click it', 'It opens another website: https://example.com/help']])
  })
  it('the save button in the dialog still follows its own code', () => {
    expect(texts('<Button className="save"')[0].slice(1)).toEqual([
      'Your app runs "saveProfile".',
      'It sends data to a server: PUT /api/profile',
      'It shows that it worked, like a thank-you message ("saved").',
    ])
  })
  it('the shadcn Button passes the tag on through Slot and {...props}', () => {
    const out = tagJsx(fs.readFileSync(`${root}/src/components/ui/button.tsx`, 'utf8'), `${root}/src/components/ui/button.tsx`, { root })!.code
    expect(out).toMatch(/<Comp data-wt-loc="src\/components\/ui\/button.tsx:\d+:\d+" className=\{buttonVariants\(\{ variant, className \}\)\} ref=\{ref\} \{\.\.\.props\} \/>/)
  })
})
