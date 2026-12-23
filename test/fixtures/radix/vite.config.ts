import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import whatsThis from '../../../src/vite'

// Real shadcn/ui pieces (Radix Slot and Dialog, class-variance-authority) and Tailwind v4.
export default defineConfig({
  root: __dirname,
  resolve: { alias: { '@': `${__dirname}/src` } },
  plugins: [whatsThis({ hint: false, explain: { mode: 'off' } }), react(), tailwindcss()],
})
