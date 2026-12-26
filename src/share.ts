/** How the link looks when someone shares it on WhatsApp, X or Slack. Reads the page the way those apps do: without running your code. */
import type { PageFinding } from './findings.js'

export interface ShareCard { title: string; description: string; image: string; findings: PageFinding[] }

export function shareCard(html: string, address: string): ShareCard {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const meta = (...names: string[]) => { for (const n of names) { const v = doc.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.getAttribute('content')?.trim(); if (v) return v } return '' }
  const own = doc.querySelector('head title')?.textContent?.trim() ?? ''
  const title = meta('og:title', 'twitter:title') || own
  const description = meta('og:description', 'twitter:description', 'description')
  const raw = meta('og:image', 'twitter:image', 'og:image:url')
  const findings: PageFinding[] = []
  const add = (level: PageFinding['level'], line: string, ask: string) => findings.push({ level, what: 'the shared link', lines: [line], problem: `When someone shares my app's link: ${line} ${ask}` })
  if (!title) add('bad', 'It has no title, so people only see the address.', 'Add a title and an og:title to the head of the page.')
  else if (/^(vite( app| \+.*)?|react app|my app|document|untitled|create next app|lovable.*)$/i.test(title)) add('bad', `Its title is still the starter one ("${title}").`, 'Set a real title and og:title.')
  else if (title.length > 70) add('look', `Its title is long (${title.length} letters), so it gets cut off.`, 'Keep it under 60 letters.')
  if (!description) add('look', 'It has no description under the title.', 'Add a description and an og:description of one or two sentences.')
  else if (description.length > 200) add('look', `Its description is long (${description.length} letters), so it gets cut off.`, 'Keep it under 160 letters.')
  let image = ''
  if (!raw) add('look', 'It has no picture. Links with a picture get noticed more.', 'Add an og:image, 1200 by 630 pixels, with its full https:// address.')
  else {
    try { image = new URL(raw, address).href } catch { /* not an address */ }
    if (!/^https?:\/\//.test(raw)) add('bad', 'The address of its picture is not a full one, so WhatsApp and others won\'t find it.', 'Use the full https:// address in og:image.')
    else if (/^https?:\/\/(localhost|127\.)/.test(raw)) add('bad', 'Its picture is on your own computer, so nobody else can see it.', 'Use the address of the live site in og:image.')
  }
  return { title, description, image, findings }
}
