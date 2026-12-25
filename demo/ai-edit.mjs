// Plays the part of an AI coding tool, so the demo is the same every time.
// The request: "Give 10% off when someone orders more than 5 things."
// The discount works. But it renamed qty to quantity in this file only, which quietly breaks
// the total that is sent to the server. `node demo/ai-edit.mjs reset` puts the file back.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const file = process.env.DEMO_CART ?? fileURLToPath(new URL('./src/cart.ts', import.meta.url))
const swaps = [
  ['  return [...cart, { ...pick, qty: 1 }]', '  return [...cart, { ...pick, quantity: 1 }]'],
  [
    '  return cart.reduce((sum, item) => sum + item.price * item.qty, 0)',
    '  const count = cart.reduce((sum, item) => sum + item.quantity, 0)\n  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)\n  return count > 5 ? total * 0.9 : total',
  ],
]
let text = fs.readFileSync(file, 'utf8')
for (const [before, after] of swaps) text = process.argv[2] === 'reset' ? text.replace(after, before) : text.replace(before, after)
fs.writeFileSync(file, text)
console.log(process.argv[2] === 'reset' ? 'cart.ts is back to how it was.' : 'The "AI" changed src/cart.ts: 10% off for more than 5 things.')
