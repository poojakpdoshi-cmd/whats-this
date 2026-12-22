# WhatsThis

Click anything in your running app and learn, in plain words, the code behind it: what it does, which files and functions run, where the data goes, and what could break.

> Status: milestone 1 of 7. Right now the Vite plugin tags every element with its source file and line. The click overlay comes in milestone 2.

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

In dev, every HTML element gets an attribute like `data-wt-loc="src/components/Checkout.tsx:42:7"`. Production builds (`vite build`) are untouched.

## How it works

The plugin runs before React's own plugin, parses each `.jsx`/`.tsx` file and adds the file, line and column to every host element (`div`, `button`, `form`, ...). Components such as `<Button>` are skipped because they may not pass unknown props to the DOM; the component chain is read from React in the browser instead. This works on React 18 and React 19 (React 19 removed the old `_debugSource` field that some tools relied on).

## Develop

```sh
npm install
npm test           # unit tests, React 18 + 19 render tests, Vite dev and build tests
npm run dev:example
```

## License

MIT
