import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import whatsThis from '../src/vite'

// A tiny pretend shop server. It counts what it really receives, so you can see that
// Break check presses "Place order" and "Delete all orders" without either arriving here.
function shopServer(): Plugin {
  let orders: unknown[] = [{ items: 1, total: 15 }]
  let writes = 0
  return {
    name: 'shop-server',
    configureServer(server) {
      server.middlewares.use('/api/orders', (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        let raw = ''
        req.on('data', (c) => (raw += c))
        req.on('end', () => {
          if (req.method === 'POST') { writes++; orders.push(JSON.parse(raw)); res.statusCode = 201 }
          if (req.method === 'DELETE') { writes++; orders = [] }
          res.end(JSON.stringify({ count: orders.length, writes }))
        })
      })
    },
  }
}

export default defineConfig({ root: __dirname, plugins: [whatsThis(), react(), shopServer()] })
