import Link from 'next/link'
import { ProductCard } from '@/components/ProductCard'
import { SubmitButton } from '@/components/SubmitButton'
import { listProducts } from '@/lib/db'
import { subscribe } from './actions'

export default async function Home() {
  const products = await listProducts()
  return (
    <main>
      <h1 className="title">Fresh bread</h1>
      {products.map((p) => (
        <ProductCard key={p.id} product={p} />
      ))}
      <Link className="more" href={`/products/${products[0].id}`}>Read more</Link>
      <form className="newsletter" action={subscribe}>
        <input name="email" type="email" placeholder="Your email" defaultValue="sam@example.com" />
        <SubmitButton>Subscribe</SubmitButton>
      </form>
    </main>
  )
}
