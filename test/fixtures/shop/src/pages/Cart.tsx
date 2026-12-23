import { Button } from '@/components/ui/button'
import { useCart } from '@/context/CartContext'

export default function Cart() {
  const { items, clearCart } = useCart()
  return (
    <main className="p-6">
      <h1>Your cart</h1>
      <ul>{items.map((p, i) => <li key={i}>{p.name}</li>)}</ul>
      <Button className="clear" onClick={clearCart}>Empty cart</Button>
    </main>
  )
}
