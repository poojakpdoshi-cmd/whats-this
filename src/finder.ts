/** Which tool do I need? Ordinary words to the right tool, for the panel and for "npx whats-this help slow". */
export interface ToolInfo { id: string; name: string; about: string; /** Words people use when they need it. */ words: string; cli?: string; group: string }

export const GROUPS = ['Something is wrong', 'Before others use it', 'Make it better', 'Understand it'] as const
const [WRONG, BEFORE, BETTER, KNOW] = GROUPS
export const TOOLS: ToolInfo[] = [
  { id: 'next', name: 'What should I do next?', about: 'The three things that matter most, with fix prompts', words: 'next todo start begin help first important priority fix now what do i do kya karu', cli: 'next', group: '' },
  { id: 'crash', name: 'What went wrong?', about: 'Errors your app had, in plain words', words: 'error crash white blank screen broken red not working stopped gadbad', group: WRONG },
  { id: 'pasted', name: 'Explain an error', about: 'Paste a message from the terminal or from your host', words: 'error message terminal build failed deploy vercel netlify npm red text paste log typescript', cli: 'error', group: WRONG },
  { id: 'changes', name: 'What did the last edit change?', about: 'In plain words, file by file', words: 'edit change diff ai changed what happened update badla', cli: 'changes', group: WRONG },
  { id: 'timeline', name: 'Earlier versions', about: 'Go back to before any of the last edits', words: 'undo back restore old version history revert git go back pehle wapas', group: WRONG },
  { id: 'launch', name: 'Is it ready to launch?', about: 'What to fix before other people use it', words: 'launch ready publish deploy online live share release check finish', cli: 'check', group: BEFORE },
  { id: 'pages', name: 'Do all pages open?', about: 'Opens every page, also the ones you are not looking at', words: 'pages open 404 blank link broken not found', group: BEFORE },
  { id: 'forms', name: 'Do the forms cope?', about: 'Empty, odd input, pressed twice', words: 'form input submit sign up contact empty twice validation', group: BEFORE },
  { id: 'safety', name: 'Who can get in?', about: 'Database rules, server addresses, passwords', words: 'security safe hack login password database supabase firebase rls private key who access attacker', cli: 'safe', group: BEFORE },
  { id: 'whatif', name: 'What if the server fails?', about: 'Errors, slow answers, empty answers, logged out', words: 'server down offline fails error slow internet api empty', group: BEFORE },
  { id: 'phone', name: 'Does it fit a phone?', about: 'What sticks out, is cut off or too small to tap', words: 'phone mobile small screen responsive android iphone cut off', group: BEFORE },
  { id: 'access', name: 'Can everyone use it?', about: 'Names, labels, colors, keyboard', words: 'accessibility blind color contrast keyboard screen reader label alt a11y', group: BEFORE },
  { id: 'share', name: 'How does the shared link look?', about: 'On WhatsApp, X, Slack', words: 'share link whatsapp preview picture title og twitter social seo google', group: BEFORE },
  { id: 'settings', name: 'Settings your app needs', about: 'Names from .env, what is missing, where to find it', words: 'env key api key secret setting missing undefined variable config where find', cli: 'settings', group: BEFORE },
  { id: 'totry', name: 'Things to try yourself', about: 'A checklist made for this app', words: 'test try checklist manual list qa', cli: 'totry', group: BEFORE },
  { id: 'speed', name: 'Why does it feel slow?', about: 'Big pictures, slow or repeated calls, a page that jumps', words: 'slow speed fast lag loading performance heavy big pictures dheema', group: BETTER },
  { id: 'money', name: 'What could cost you money?', about: 'Paid services, and calls that run too often', words: 'money cost bill price expensive paid openai stripe free limit paisa kharcha', cli: 'money', group: BETTER },
  { id: 'left', name: 'What can be thrown away?', about: 'Files, code and packages that nothing uses', words: 'unused clean delete remove old files junk dead code duplicate mess cleanup', cli: 'leftovers', group: BETTER },
  { id: 'package', name: 'Is this package real?', about: 'Before you install what your AI suggests', words: 'package npm install library real fake safe module dependency suggested made up', cli: 'package', group: BETTER },
  { id: 'tour', name: "What's on this page?", about: 'Everything you can click or type in', words: 'page tour list buttons what is here show', group: KNOW },
  { id: 'file', name: 'What is this file?', about: 'What it is for, who uses it, and if you can delete it', words: 'file what is folder explain delete can i package.json config tsconfig meaning', cli: 'file', group: KNOW },
  { id: 'map', name: 'Map of your app', about: 'Pages, parts, server calls and data', words: 'map overview structure pages how is it built whole', cli: 'map', group: KNOW },
  { id: 'people', name: 'What does it know about people?', about: 'Personal details, where they are kept, who gets them', words: 'privacy data personal gdpr email policy people collect', cli: 'data', group: KNOW },
  { id: 'words', name: 'Words explained', about: 'API, state, 404 and more', words: 'word meaning glossary api state what does mean term matlab', group: KNOW },
  { id: 'handover', name: 'README and notes for your AI', about: 'Made from your code', words: 'readme agents claude cursor rules notes documentation describe github', cli: 'readme', group: KNOW },
  { id: 'report', name: 'Health report', about: 'Everything on one page, to keep or to send', words: 'report send friend developer print pdf summary everything', cli: 'report', group: KNOW },
]
const SMALL = new Set('a an the is it my i do does to of in on for and or this that what how why can me app with be not its'.split(' '))
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')

/** Best first. Empty when no word fits. */
export function findTools(query: string, list = TOOLS): ToolInfo[] {
  const asked = query.toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter((w) => w.length > 1 && !SMALL.has(w))
  if (!asked.length) return []
  const score = (t: ToolInfo) => {
    const has = (text: string, w: string) => text.toLowerCase().split(/[^\p{L}\p{N}.]+/u).some((x) => x === w || (w.length > 3 && (stem(x) === stem(w) || x.startsWith(w))))
    const each = asked.map((w) => (has(t.name, w) ? 3 : 0) + (has(t.words, w) ? 2 : 0) + (has(t.about, w) ? 1 : 0))
    // "pay button" is a part of the page, not a tool that knows the word "button".
    return each.filter(Boolean).length < asked.length * 0.6 ? 0 : each.reduce((a, b) => a + b, 0)
  }
  return list.map((t) => ({ t, s: score(t) })).filter((x) => x.s > 1).sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.t)
}
