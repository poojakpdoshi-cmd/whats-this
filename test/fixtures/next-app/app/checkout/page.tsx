'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export default function Checkout() {
  const router = useRouter()
  const [error, setError] = useState('')

  async function pay() {
    const res = await fetch('/api/orders', { method: 'POST', body: JSON.stringify({ item: 'Rye loaf' }) })
    if (!res.ok) return setError('That did not work.')
    router.push('/thanks')
  }

  return (
    <main>
      <h1>Checkout</h1>
      <button className="pay" onClick={pay}>Pay now</button>
      <p className="error">{error}</p>
    </main>
  )
}
