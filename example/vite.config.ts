import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import whatsThis from '../src/vite'

// A tiny pretend server for the demo, so "Do it for real" gets a real answer.
// It counts orders, which makes the double-tap bug easy to see.
function demoApi(): Plugin {
  let orders = 0
  return {
    name: 'demo-api',
    configureServer(server) {
      server.middlewares.use('/api/orders', (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        if (req.method === 'POST') {
          orders++
          setTimeout(() => { res.statusCode = 201; res.end(JSON.stringify({ id: `order-${orders}`, orders })) }, 600)
        } else {
          res.end(JSON.stringify({ orders }))
        }
      })
    },
  }
}

export default defineConfig({
  root: __dirname,
  plugins: [whatsThis(), react(), demoApi()],
})
