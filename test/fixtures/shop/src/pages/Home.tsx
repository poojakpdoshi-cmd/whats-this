import { Link } from 'react-router-dom'
import { ProductCard } from '@/components/ProductCard'
import { SignupDialog } from '@/components/SignupDialog'
import { useCart, type Product } from '@/context/CartContext'

const products: Product[] = [
  { id: 'mug', name: 'Coffee mug', price: 299 },
  { id: 'tee', name: 'T-shirt', price: 499 },
]

export default function Home() {
  const { items } = useCart()
  return (
    <main className="mx-auto max-w-3xl p-6">
      <header className="flex justify-between">
        <h1 className="text-2xl font-bold">Little Shop</h1>
        <Link to="/cart" className="cart-link">Cart ({items.length})</Link>
      </header>
      <SignupDialog />
      <section className="grid grid-cols-2 gap-4">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </section>
    </main>
  )
}
