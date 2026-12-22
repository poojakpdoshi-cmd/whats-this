# WhatsThis

Click anything in your running app and learn, in plain words, the code behind it: what it does, which files and functions run, where the data goes, and what could break.

> Status: milestone 4 of 7. Hold Alt and click anything to see what it is, where its code lives, which parts of your app it belongs to, and what runs step by step when you use it. A plain-words summary and "what could break" come in a later milestone.

## Install (React + Vite)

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

WhatsThis reads your code to find the steps. It spots server calls (`fetch`, axios), Supabase tables, browser storage, page changes, screen updates (`useState`) and functions from your other files. Nothing is sent anywhere: the steps come from your own dev server.
- **Open this line in VS Code** jumps straight to the code. **Esc** closes the card.

Options: `whatsThis({ overlay: false })` keeps only the tags, `whatsThis({ hint: false })` hides the first-time tip.

Behind the scenes, in dev every HTML element gets an attribute like `data-wt-loc="src/components/Checkout.tsx:42:7"`. Production builds (`vite build`) are untouched.

## How it works

The plugin runs before React's own plugin, parses each `.jsx`/`.tsx` file and adds the file, line and column to every host element (`div`, `button`, `form`, ...). Components such as `<Button>` are skipped because they may not pass unknown props to the DOM; the overlay reads which components drew an element from React itself, in the browser. This works on React 18 and React 19 (React 19 removed the old `_debugSource` field that some tools relied on).

## Develop

```sh
npm install
npm test           # unit tests, overlay tests on React 18 + 19 (jsdom), Vite dev and build tests
npm run dev:example
```

## License

MIT
