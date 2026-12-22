export type Order = { id: string; total: number }

export async function createOrder(total: number): Promise<Order> {
  const res = await fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ total }),
  })
  return res.json()
}
