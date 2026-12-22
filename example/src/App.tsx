import { useState } from 'react'

type Item = { name: string; price: number }

const items: Item[] = [
  { name: 'Notebook', price: 120 },
  { name: 'Pen', price: 20 },
]

function PayButton({ total }: { total: number }) {
  // Planted bug for the demo: nothing stops a second tap while paying.
  const [paying, setPaying] = useState(false)
  async function pay() {
    setPaying(true)
    await fetch('/api/orders', { method: 'POST', body: JSON.stringify({ total }) })
    setPaying(false)
  }
  return (
    <button className="pay" onClick={pay}>
      {paying ? 'Paying...' : `Pay now (Rs ${total})`}
    </button>
  )
}

export function App() {
  const total = items.reduce((sum, i) => sum + i.price, 0)
  return (
    <>
      <main>
        <h1>Checkout</h1>
        <ul>
          {items.map((i) => (
            <li key={i.name}>{i.name}: Rs {i.price}</li>
          ))}
        </ul>
        <PayButton total={total} />
      </main>
    </>
  )
}
