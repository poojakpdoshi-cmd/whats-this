import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import whatsThis from '../../../src/vite'

// A shop like the ones AI app builders make: TypeScript, a router, a ui/button
// component, a context hook, a zustand store, a modal with a form.
export default defineConfig({
  root: __dirname,
  resolve: { alias: { '@': `${__dirname}/src` } },
  plugins: [
    whatsThis({ hint: false, explain: { mode: 'off' } }),
    react(),
    {
      name: 'fixture-api',
      configureServer(server) {
        server.middlewares.use('/api/signup', (req, res) => {
          res.statusCode = req.method === 'POST' ? 201 : 405
          res.setHeader('Content-Type', 'application/json')
          res.end('{"ok":true}')
        })
      },
    },
  ],
})
