# WhatsThis

Click anything in your running app and learn, in plain words, the code behind it: what it does, which files and functions run, where the data goes, and what could break.

![The WhatsThis card for an "Add to cart" button](docs/card-shop.png)

> Status: not yet published. Works with React apps that use Vite or Next.js (14, 15 and 16). Tested in real Chromium on the demo app, on a shop built the way AI app builders write apps, and on a Next.js shop.

## Install

The easy way, from your project's main folder:

```sh
npx whats-this init
```

It adds WhatsThis to your `vite.config` or `next.config`, asks how you'd like things explained, and can connect Claude Code and Cursor. Then run `npm install` and `npm run dev`.

If something doesn't work, `npx whats-this doctor` checks your setup and says, in plain words, what to fix (for example: WhatsThis isn't in your `vite.config` or `next.config`, React is too old, no AI model was found, or your API key file isn't ignored by git).

### By hand: React + Vite

```sh
npm i -D whats-this
```

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import whatsThis from 'whats-this/vite'

export default defineConfig({
  plugins: [whatsThis(), react()],
})
```

### By hand: Next.js

```sh
npm i whats-this
```

```ts
// next.config.ts (or .mjs)
import type { NextConfig } from 'next'
import withWhatsThis from 'whats-this/next'

const nextConfig: NextConfig = {}

export default withWhatsThis(nextConfig)
```

With `next.config.js` and `module.exports`, use `const withWhatsThis = require('whats-this/next')`. If you wrap your config in other tools too, keep `withWhatsThis(...)` on the outside. It's a normal dependency here, not a dev one, because `next start` reads `next.config` on your live server. There it does nothing: it hands your config back unchanged.

### Then

Start your app (`npm run dev`), then:

- **Hold Alt** (Option on Mac) and move your mouse: each part of the page lights up with its name and file.
- **Alt + click** it: a card says, in plain words, what it is, which file and line draw it, which parts of your app it sits inside, and what runs when you use it, step by step. Your app does not react to that click.

For the demo Pay button, the card says:

> **When you click it:**
> 1. Your app runs pay (App.tsx, line 14).
> 2. It updates what you see on screen by changing "paying".
> 3. It calls createOrder from api/orders.ts, line 3.
>    ↳ That sends data to a server: POST /api/orders

Press **Do it for real and watch** in the card and WhatsThis really clicks it, then tells you what actually happened in the next few seconds:

> **What really happened:**
> Your app talked to a server once:
> • POST /api/orders: the server said it was saved (201), in 120 ms.
> The screen changed in one place: a button (App.tsx, line 20).

It catches server calls (`fetch` and `XMLHttpRequest`, so axios too), which parts of the screen changed, page address changes and errors, with plain words for server answers like 401 ("said you need to log in") or 500 ("had an error on its side"). It never reads what was sent or received, and it hides the values in addresses (`/api/orders?id=…`). This is a real click, so it may save data or call your server, and the card says so.

## What should I do next?

![The three things that matter most, with fix prompts](docs/what-next.png)

Too many tools to choose from? Press the **WhatsThis** button in the corner, then **What should I do next?**. It runs the checks that read your code, adds what the checks in your browser found, and shows the three things that matter most. Copy one fix prompt, or all three as one message that has your AI do them one at a time.

- **I fixed something. Look again** says what is really gone since last time.
- **Not a problem** hides a finding you looked at and are fine with, in every check, in the terminal and for your coding agent. It is kept in `.whats-this.json` in your project, and you can bring it back.
- Not sure which tool you need? Type it in **Find something**: "my app is slow", "share on whatsapp", "undo". The same box still finds the code behind "pay button".

In the terminal: `npx whats-this next`, and `npx whats-this help slow`.

## Did the AI break something?

You asked your AI for one thing. What else changed? Press the **WhatsThis** button in the corner of your app (or Alt + Shift + B).

![Break check after an edit that broke the order total](docs/break-check.png)

1. **Before** you ask your AI for a change, press **Remember how it works now**. WhatsThis tries every button, link, form and box on the page and notes what each one does.
2. **After** the change, the button turns yellow. Press **See what broke**. It tries everything again and says, in plain words, what stopped working and what changed, with the file and line.
3. For each problem, **Copy a small fix prompt** for your AI, or press **Undo the last edit**. After an undo it checks again, so you can see that it worked.

**It presses "Pay" and "Delete" without paying or deleting.** The pressing happens in a hidden copy of your page:

- Anything that would save, order, delete or log out is not sent. WhatsThis answers it itself with "yes, done". This covers `fetch`, `XMLHttpRequest`, beacons, live messages (WebSocket), Next.js server actions and ordinary forms.
- What your app keeps in the browser is a throwaway copy, and it can't leave the page, open tabs, show message boxes or use your clipboard.
- Calls that only read (GET) are really made, except to addresses that sound like an action, such as `/api/delete` or `/logout`. WhatsThis also reads your server code (Next.js routes, Express and the like): a press can't reach a GET that changes something there. If your server is in another project, it can't know, and that call would really happen.
- The page is opened once or twice per part, like opening it in new tabs, so a visit counter will go up.

What it can't see: mistakes in your server's own saving code (nothing real is sent there), things that take more than two presses to get to, and work done in web workers. It tries up to 30 parts of a page, and up to 10 more that only show up after a press, such as the buttons inside a pop-up. If your app reads data with POST, list those paths so they're really sent: `whatsThis({ checkAllow: ['/api/search'] })`.

### Undo, without git

WhatsThis keeps the last versions of your source files in `node_modules/.cache/whats-this/`, on your computer only. **Undo the last edit** puts back every file that edit touched and nothing else, and **Put the edit back** reverses that. Changes less than 20 seconds apart count as one edit. It never runs git or changes your git history, never touches `.env` files, `package.json` or lock files, and if a file changed after you looked, it stops and changes nothing. When you switch branch or pull, it starts afresh. Turn it off with `whatsThis({ undo: false })`.

### A smaller message for your AI

![The "What's wrong?" box on a card](docs/token-saver.png)

Alt + click the part that's wrong and press **Something's wrong with this**. WhatsThis presses it in the hidden copy and copies a message with your words, what happened, and only the lines of code behind that part.

It also says how big the message is, next to how big the files behind that part are if your AI reads them whole. Both are counted the same way: characters divided by 4. Against a real tokenizer (o200k) that estimate was between 14% under and 4% over on our test apps. How much you save depends on your files:

| Test app in this repo | Parts | Small messages | Whole files | Saved |
| --- | --- | --- | --- | --- |
| Chai stall demo | 5 | 1,857 | 2,988 | 38% |
| shadcn/ui page | 7 | 2,206 | 3,966 | 44% |
| Lovable-style page | 4 | 1,147 | 1,558 | 26% |
| Shop | 8 | 3,165 | 3,706 | 15% |
| Next.js shop | 6 | 2,324 | 2,103 | none, the files are tiny |

These are small apps. The longer your files, the more it saves. Check any part yourself with `npx whats-this tokens src/App.tsx:20:5`.

## More tools

Under **More tools** in the same panel:

| Tool | What it tells you |
| --- | --- |
| **What went wrong?** | When your app crashes, the button turns red. One press explains the error in plain words, with the file, the line and a fix prompt. Typos that stop your code from loading too (Vite). |
| **Explain an error** | Paste a message from the terminal, or a whole log from Vercel or Netlify. It finds the line that matters and says what it means, what helps, and which of your files it is about. |
| **What is this file?** | Your AI says "I changed useAuth.ts". This says what that file is for, which pages use it, and if you can delete it. It knows `package.json`, `.gitignore`, `node_modules` and the like as well. |
| **Is this package real?** | Before you install what your AI suggests: does it exist, do people use it, is it brand new, or is its name a trick on a well-known one? Only the name is sent, to npm. |
| **What did the last edit change?** | Your AI's last edit, file by file, without code: new and missing buttons, changed words, server calls that came or went. It warns when a field was renamed in one file and others still use the old name. |
| **Is it ready to launch?** | One list from your code: keys in the code, `localhost` addresses, links to pages that don't exist, packages your project doesn't have (AI tools sometimes make them up), buttons that do nothing, filler text, starter titles, `console.log` lines, missing error messages. |
| **Do all pages open?** | Opens every page of your app in a hidden copy, also the ones you're not looking at: blank pages, errors, failed server calls, links to pages that don't exist. |
| **Do the forms cope?** | Sends each form empty, with odd input, twice and with a failing server. Nothing reaches your real server. |
| **Who can get in?** | Database tables without rules (Supabase, Firebase), server addresses that change data without asking who it is, passwords checked in the browser, and a list of who can use what. |
| **What could cost you money?** | Paid services in your code, and calls that never stop: loops, timers, one call for every letter typed. |
| **Settings your app needs** | Every name your code reads from `.env`: what's missing, where to find it, and which ones can't work in the browser. Never the values. |
| **Things to try yourself** | A checklist made for your app, with what should happen. It remembers your ticks. |
| **Health report** | Everything on one page, as a file you can keep or send. No code and no `.env` values in it. |
| **What if the server fails?** | How the page and each part cope with a server error, a slow server, an empty answer and a logged-out one. It finds "Paid. Thank you!" after a failed payment. |
| **Does it fit a phone?** | What sticks out, is cut off or is too small to tap at 360 pixels wide, and a phone-size copy you can use. |
| **Can everyone use it?** | Missing labels and descriptions, colors that are hard to read, buttons a keyboard can't reach. |
| **Why does it feel slow?** | Pictures far bigger than they show, server calls that are slow or repeated, and a page that jumps while it loads. |
| **How does the shared link look?** | The card people see when your link is shared on WhatsApp, X or Slack, and what's missing from it. |
| **Earlier versions** | Your last edits in plain words. Go back to before any of them, and bring them in again one at a time. Without git. |
| **What does it know about people?** | Which personal details your app asks for, where they are kept, and which outside services get something. It can ask your AI for a privacy page. |
| **What can be thrown away?** | Files, functions, packages and pictures nothing uses, and files that are nearly the same (Header and HeaderNew). |
| **README and notes for your AI** | A README and an `AGENTS.md`, made from your code. What the code can't tell stays a blank to fill in. |
| **Words explained** | API, state, 404, `.env` and 26 more, in English, Hinglish or Hindi. |
| **Map of your app** | Pages, the parts on them, their server calls and data. Copy it for your AI, or save it as Markdown. |
| **Where is... the pay button?** | Type ordinary words, get the part of the page and its code. |

![Every page of the app, with the broken ones first](docs/pages.png)

"Do all pages open?" goes through up to 25 pages, as the person who is signed in. A page like `/product/:id` is opened only when a link on another page shows a real address, and pages that sound like signing out are left alone. "Do the forms cope?" tries up to five forms on the page you're on, not the ones inside a pop-up.

![Who can get in](docs/who-can-get-in.png)

"Who can get in?" reads code, SQL files and Firebase rules in your project folder. It tries nothing on your server and it can miss things, or warn about something you check in a way it doesn't know. For an app with payments or private data, ask someone who knows security as well.

![What if the server fails](docs/what-if.png)

"What if?" is acted out in the same hidden copy as Break check: your real server is never told that anything is wrong, and nothing is saved, ordered or deleted. It tries the page itself and up to six parts. In Next.js, data that your server puts into the page before it arrives can't be tried this way. The launch check reads code, so it can't see how your server is set up. Treat all of these as help, not as a guarantee.

To keep wrong warnings out, the checks that read code were tried on eleven public React and Next.js apps (their code was only read, not run), and what they got wrong there is now in the tests.

### Change words and looks on the page

![Changing a heading on the page](docs/change.png)

Alt + click a part and press **Change the words or the look**. Type new words, or pick a size, color or corners if you use Tailwind, and it is saved in your source file. **Undo** takes back exactly that. It only changes words and class names that are written right in your code, checks that the file still reads as code first, never touches files outside your project, and stops if the code changed since you clicked. With `undo: false` it is off.

### Ask your AI for a change

Alt + click a part and press **Ask my AI for a change**. It says on which pages that part shows, so a small change doesn't surprise you somewhere else, and copies a message with your words, that warning, and only the lines of code behind the part.

### Hindi and Hinglish

Pick **हिन्दी** or **Hinglish** at the bottom of the panel. Cards, steps, risks and the main screens change; a sentence that isn't translated yet stays in English. If you use an AI model for explanations, it answers in that language. Messages you copy for your AI stay in English.

### In the terminal

```sh
npx whats-this next                # the three things that matter most (--prompt: one message for your AI)
npx whats-this help slow           # find the right command with your own words
npx whats-this error "..."         # explain an error (or: npm run build 2>&1 | npx whats-this error)
npx whats-this file useAuth        # what is this file, and can I delete it?
npx whats-this package some-name   # is this package real?
npx whats-this hidden              # what you marked as "not a problem"
npx whats-this check               # is it ready to launch? (--strict fails a build when something must be fixed)
npx whats-this map --out=MAP.md    # the map as a file
npx whats-this where pay button    # find the code behind ordinary words
npx whats-this changes             # what the last edit changed
npx whats-this data                # what your app knows about people
npx whats-this safe                # who can get in? (--strict fails a build on an open door)
npx whats-this settings            # which .env settings it needs (--save makes .env.example, names only)
npx whats-this money               # what could cost you money
npx whats-this leftovers           # what nothing uses
npx whats-this totry               # a checklist made for your app
npx whats-this report              # the health report (--out=report.html)
npx whats-this readme              # a README made from your code (--out=README.md)
npx whats-this notes               # notes for your AI (--out=AGENTS.md)
```

## Plain-words explanations

At the top of the card WhatsThis says what the thing is for, where the data goes and what could break. You choose how:

| Way | Cost | What leaves your computer |
|---|---|---|
| **No model** (works out of the box) | Free | Nothing. The card is built from your code alone, including real risk checks. |
| **Local model with [Ollama](https://ollama.com)** | Free | Nothing. Install Ollama, run `ollama pull qwen2.5-coder:7b`, and WhatsThis finds it. Needs about 8 GB of memory and can take 10 to 20 seconds. |
| **Your own API key** | Your provider's normal price, about a cent per explanation | Only the functions behind the click, with passwords and keys hidden first. The card asks before the first send. |

Set a key in a `.env.local` file (WhatsThis reads it on your dev server only; it never reaches the browser, and `init` makes sure git ignores it), or in your shell:

```sh
ANTHROPIC_API_KEY=...        # or OPENAI_API_KEY=...
# Any OpenAI-compatible API (OpenRouter, Gemini's OpenAI API, ...):
WHATSTHIS_API_KEY=... WHATSTHIS_PROVIDER=openai WHATSTHIS_BASE_URL=https://openrouter.ai/api/v1 WHATSTHIS_MODEL=...
```

Or in `vite.config.ts`: `whatsThis({ explain: { mode: 'local' } })` (in Next.js: `withWhatsThis(nextConfig, { explain: { mode: 'local' } })`), `mode: 'off'`, or `{ provider: 'openai', model: '...' }`. Your key stays on your dev server and is never sent to the browser. Model names change often, so check your provider's list if a default stops working.

Each risk has a **Copy a fix prompt** button. It copies a short message you can paste into Cursor, Claude, Lovable, Bolt or any AI coding tool, naming the thing you clicked, its files and the problem, and asking for the smallest fix and a plain-words summary. **Copy a question for your AI** does the same for "explain this to me".

Even with no model, WhatsThis checks for: buttons that can be tapped twice while saving, server calls with no error handling, server answers that are never checked, and secret keys written in front-end code.

## Ask your coding agent (Claude Code, Cursor)

If you already use Claude Code or Cursor, they can explain what you click, at no extra cost. `npx whats-this init` sets this up (it writes `.mcp.json` and `.cursor/mcp.json`), or add this yourself:

```json
{ "mcpServers": { "whats-this": { "command": "npx", "args": ["whats-this", "mcp"] } } }
```

Then Alt + click something in your app and ask your agent "what does the thing I just clicked do?". It gets 20 tools: `whatsthis_next` (the three things that matter most), `whatsthis_about_file`, `whatsthis_check_package`, `whatsthis_last_click`, `whatsthis_recent_clicks`, `whatsthis_explain`, `whatsthis_problem` (what you last reported as wrong, as the small message above), `whatsthis_break_check` (what the last check found), `whatsthis_error` (the last crash), `whatsthis_last_edit`, `whatsthis_launch_check`, `whatsthis_app_map`, `whatsthis_where_is`, `whatsthis_personal_data`, `whatsthis_who_can_get_in`, `whatsthis_settings`, `whatsthis_costs`, `whatsthis_leftovers`, `whatsthis_what_uses_this` and `whatsthis_page_checks` (what the pages, forms, phone, easy-to-use, speed, sharing and "What if?" checks found). WhatsThis remembers your last 10 clicks in `node_modules/.cache/whats-this/` (locations and labels only). That folder also holds the remembered pages and the old versions of your files for Undo.

## Works with how AI builders write apps

Tested on a shop with TypeScript, React Router, a shadcn-style `ui/button`, a cart context with a `useCart()` hook, a zustand store and a modal form:

- Clicking a `<Button>` from your `components/ui` folder shows the place where *you* used it (ProductCard.tsx), not the generic button file. WhatsThis tags each place you use a component, and the button passes that tag down to the page.
- `const { addItem } = useCart()`, `useContext(...)`, `useCallback(...)` and zustand stores (`useStore((s) => s.toggle)`) are followed into the file that defines them.
- A submit button with no `onClick` of its own explains what its form does. Router links say which page they open.
- "Drawn by" lists only your own components, not the router's internals.
- Pages are found in Next.js, in React Router (`<Route>`, `createBrowserRouter`, lazy pages, `app/routes.ts`) and in TanStack Router.
- Real shadcn/ui and Radix: `asChild` buttons, `DialogTrigger` and `DialogClose` ("It opens a pop-up window."), buttons inside a Radix dialog, with Tailwind v4. Alt + click never opens or closes anything, even for menus that react to the press instead of the click.

Turn component tagging off with `whatsThis({ components: false })` if a component of yours complains about an unknown `data-wt-loc` prop.

## Next.js

![The WhatsThis card for a newsletter button in a Next.js app](docs/card-next.png)

Everything above works in Next.js too: Alt + click, **Do it for real and watch**, the page tour and the plain-words cards. On top of that:

- **Server actions** (`<form action={save}>`, `useActionState`, or called from a click) are followed onto your server: which function runs, which database table changes (Prisma, Drizzle, SQL or Supabase), which page you land on.
- **Your own API** (`fetch('/api/orders')`) is followed into the file that answers it, like `app/api/orders/route.ts` or `pages/api/orders.ts`.
- **Parts made on the server** say so, and "drawn by" still names your pages and components (on Next.js 15 and 16; version 14 names only the parts that run in the browser).
- **What could break** adds two checks: an error on the server that would replace the whole page, and a server function that changes or deletes data with no login check in it.

| | App Router | Pages Router |
|---|---|---|
| Next.js 16 and 15 (Turbopack or webpack) | works | works |
| Next.js 14 (`next dev`) | works | works |
| Next.js 14 with `--turbo` | off, and it says so | off, and it says so |

Parts that show data say where it comes from: `getServerSideProps` and `getStaticProps` in the Pages Router, `async` components in the App Router, and `useEffect` in the browser. It looks in the page's own file, so a part in another file that gets the data passed in doesn't say so yet.

How it fits in: in `next dev` only, a small step tags your files as Next.js compiles them, and the overlay talks to addresses under `/_next/static/__whatsthis` on your own dev server. `next build` and `next start` are untouched. If a login check of yours (`proxy.ts` or `middleware.ts`) also covers `/_next/static`, leave that path out of it, as the Next.js docs suggest.

Options go second: `withWhatsThis(nextConfig, { hint: false, components: false })`.

## How the steps are found

WhatsThis reads your code to find the steps. It spots server calls (`fetch`, axios), Supabase tables, browser storage, page changes, screen updates (`useState`) and functions from your other files. Nothing is sent anywhere: the steps come from your own dev server.
- **Open this line in VS Code** jumps straight to the code. **Esc** closes the card.
- **Alt + Shift + W** opens a page tour ([screenshot](docs/page-tour.png)): a list of everything on the page you can click or type in, with one line on what each does. Pick one to open its card.

Options: `whatsThis({ overlay: false })` keeps only the tags, `whatsThis({ hint: false })` hides the first-time tip.

Behind the scenes, in dev every HTML element gets an attribute like `data-wt-loc="src/components/Checkout.tsx:42:7"`. Production builds (`vite build`, `next build`) are untouched.

## How it works

The plugin runs before React's own plugin, parses each `.jsx`/`.tsx` file and adds the file, line and column to every host element (`div`, `button`, `form`, ...). Components such as `<Button>` are skipped because they may not pass unknown props to the DOM; the overlay reads which components drew an element from React itself, in the browser. This works on React 18 and React 19 (React 19 removed the old `_debugSource` field that some tools relied on).

## Try the demo

```sh
git clone <this repo> && cd whats-this
npm install
npm run dev:example
```

Open the page, hold Alt and click **Pay now**. Press **Do it for real and watch**: the demo's pretend server answers "saved (201)". Tap Pay twice quickly and the order count goes up by two: that's the bug the card warned about.

To see **Break check**, run `npm run demo`, then follow the [one-minute demo](docs/DEMO.md).

## Develop

```sh
npm install
npm test           # unit tests, overlay tests on React 18 + 19 (jsdom), Vite dev and build tests, Next.js config tests
WT_CHROMIUM=/path/to/chrome npm run test:e2e   # real-browser tests; they fail (not skip) without WT_CHROMIUM
                   # the Next.js ones download Next.js 14, 15 and 16 into a temporary folder first
npm run dev:example
```

## License

MIT
