import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import whatsThis from '../src/vite'

export default defineConfig({
  root: __dirname,
  plugins: [whatsThis(), react()],
})
