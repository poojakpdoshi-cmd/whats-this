export interface CartItem { name: string; price: number; qty: number }

export const MENU = [
  { name: 'Masala chai', price: 15 },
  { name: 'Samosa', price: 20 },
]

export function addItem(cart: CartItem[], pick: { name: string; price: number }): CartItem[] {
  const there = cart.find((item) => item.name === pick.name)
  if (there) return cart.map((item) => (item === there ? { ...item, qty: item.qty + 1 } : item))
  return [...cart, { ...pick, qty: 1 }]
}

export function cartTotal(cart: CartItem[]): number {
  return cart.reduce((sum, item) => sum + item.price * item.qty, 0)
}
