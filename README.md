# WhatsThis

Click anything in your running app and learn, in plain words, the code behind it: what it does, which files and functions run, where the data goes, and what could break.

![The WhatsThis card for an "Add to cart" button](docs/card-shop.png)

> Status: milestone 15, not yet published. Tested in real Chromium on the demo app and on a shop built the way AI app builders write apps.

## Install (React + Vite)

The easy way, from your project's main folder:

```sh
npx whats-this init
```

It adds WhatsThis to your `vite.config`, asks how you'd like things explained, and can connect Claude Code and Cursor. Then run `npm install` and `npm run dev`.

If something doesn't work, `npx whats-this doctor` checks your setup and says, in plain words, what to fix (for example: the plugin isn't in `vite.config`, React is too old, no AI model was found, or your API key file isn't ignored by git).

Or by hand:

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

Or in `vite.config.ts`: `whatsThis({ explain: { mode: 'local' } })`, `mode: 'off'`, or `{ provider: 'openai', model: '...' }`. Your key stays on your dev server and is never sent to the browser. Model names change often, so check your provider's list if a default stops working.

Each risk has a **Copy a fix prompt** button. It copies a short message you can paste into Cursor, Claude, Lovable, Bolt or any AI coding tool, naming the thing you clicked, its files and the problem, and asking for the smallest fix and a plain-words summary. **Copy a question for your AI** does the same for "explain this to me".

Even with no model, WhatsThis checks for: buttons that can be tapped twice while saving, server calls with no error handling, server answers that are never checked, and secret keys written in front-end code.

## Ask your coding agent (Claude Code, Cursor)

If you already use Claude Code or Cursor, they can explain what you click, at no extra cost. `npx whats-this init` sets this up (it writes `.mcp.json` and `.cursor/mcp.json`), or add this yourself:

```json
{ "mcpServers": { "whats-this": { "command": "npx", "args": ["whats-this", "mcp"] } } }
```

Then Alt + click something in your app and ask your agent "what does the thing I just clicked do?". It gets three tools: `whatsthis_last_click`, `whatsthis_recent_clicks` and `whatsthis_explain`. WhatsThis remembers your last 10 clicks in `node_modules/.cache/whats-this/` (locations and labels only, no code).

## Works with how AI builders write apps

Tested on a shop with TypeScript, React Router, a shadcn-style `ui/button`, a cart context with a `useCart()` hook, a zustand store and a modal form:

- Clicking a `<Button>` from your `components/ui` folder shows the place where *you* used it (ProductCard.tsx), not the generic button file. WhatsThis tags each place you use a component, and the button passes that tag down to the page.
- `const { addItem } = useCart()`, `useContext(...)`, `useCallback(...)` and zustand stores (`useStore((s) => s.toggle)`) are followed into the file that defines them.
- A submit button with no `onClick` of its own explains what its form does. Router links say which page they open.
- "Drawn by" lists only your own components, not the router's internals.
- Real shadcn/ui and Radix: `asChild` buttons, `DialogTrigger` and `DialogClose` ("It opens a pop-up window."), buttons inside a Radix dialog, with Tailwind v4. Alt + click never opens or closes anything, even for menus that react to the press instead of the click.

Turn component tagging off with `whatsThis({ components: false })` if a component of yours complains about an unknown `data-wt-loc` prop.

## How the steps are found

WhatsThis reads your code to find the steps. It spots server calls (`fetch`, axios), Supabase tables, browser storage, page changes, screen updates (`useState`) and functions from your other files. Nothing is sent anywhere: the steps come from your own dev server.
- **Open this line in VS Code** jumps straight to the code. **Esc** closes the card.
- **Alt + Shift + W** opens a page tour ([screenshot](docs/page-tour.png)): a list of everything on the page you can click or type in, with one line on what each does. Pick one to open its card.

Options: `whatsThis({ overlay: false })` keeps only the tags, `whatsThis({ hint: false })` hides the first-time tip.

Behind the scenes, in dev every HTML element gets an attribute like `data-wt-loc="src/components/Checkout.tsx:42:7"`. Production builds (`vite build`) are untouched.

## How it works

The plugin runs before React's own plugin, parses each `.jsx`/`.tsx` file and adds the file, line and column to every host element (`div`, `button`, `form`, ...). Components such as `<Button>` are skipped because they may not pass unknown props to the DOM; the overlay reads which components drew an element from React itself, in the browser. This works on React 18 and React 19 (React 19 removed the old `_debugSource` field that some tools relied on).

## Try the demo

```sh
git clone <this repo> && cd whats-this
npm install
npm run dev:example
```

Open the page, hold Alt and click **Pay now**. Press **Do it for real and watch**: the demo's pretend server answers "saved (201)". Tap Pay twice quickly and the order count goes up by two: that's the bug the card warned about.

## Develop

```sh
npm install
npm test           # unit tests, overlay tests on React 18 + 19 (jsdom), Vite dev and build tests
WT_CHROMIUM=/path/to/chrome npm run test:e2e   # real-browser tests; they fail (not skip) without WT_CHROMIUM
npm run dev:example
```

## License

MIT
