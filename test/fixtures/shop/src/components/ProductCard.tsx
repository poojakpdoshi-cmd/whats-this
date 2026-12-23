import { Button } from '@/components/ui/button'
import { useCart, type Product } from '@/context/CartContext'
import { useWishlist } from '@/store/useWishlist'

export function ProductCard({ product }: { product: Product }) {
  const { addItem } = useCart()
  const toggle = useWishlist((s) => s.toggle)
  const saved = useWishlist((s) => s.ids.includes(product.id))

  return (
    <div className="rounded-lg border p-4">
      <h3 className="font-semibold">{product.name}</h3>
      <p className="text-muted-foreground">Rs {product.price}</p>
      <Button className="add" onClick={() => addItem(product)}>
        Add to cart
      </Button>
      <Button className="wish" variant="outline" onClick={() => toggle(product.id)} aria-label="Save for later">
        {saved ? '♥' : '♡'}
      </Button>
    </div>
  )
}
