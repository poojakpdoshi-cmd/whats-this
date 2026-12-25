import { cartTotal, type CartItem } from './cart'

export async function placeOrder(cart: CartItem[]) {
  const res = await fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: cart.length, total: cartTotal(cart) }),
  })
  if (!res.ok) throw new Error('The order was not saved')
}

export async function orderCount(): Promise<number> {
  const res = await fetch('/api/orders')
  return (await res.json()).count
}

export async function deleteOrders() {
  await fetch('/api/orders', { method: 'DELETE' })
}
