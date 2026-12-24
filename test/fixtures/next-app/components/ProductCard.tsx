'use client'

import { useState, useTransition } from 'react'
import { likeProduct } from '@/app/actions'
import { Button } from '@/components/ui/button'

export function ProductCard({ product }: { product: { id: string; name: string } }) {
  const [likes, setLikes] = useState(0)
  const [pending, startTransition] = useTransition()

  function like() {
    startTransition(async () => {
      setLikes(await likeProduct(product.id))
    })
  }

  return (
    <article className="card">
      <h2>{product.name}</h2>
      <Button className={`like ${product.id}`} disabled={pending} onClick={like}>Like ({likes})</Button>
    </article>
  )
}
