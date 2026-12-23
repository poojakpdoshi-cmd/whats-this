import { createContext, useContext, useState, type ReactNode } from 'react'

export type Product = { id: string; name: string; price: number }

type CartValue = {
  items: Product[]
  addItem: (p: Product) => void
  clearCart: () => void
}

const CartContext = createContext<CartValue | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Product[]>([])

  const addItem = (product: Product) => {
    setItems((prev) => {
      const next = [...prev, product]
      localStorage.setItem('cart', JSON.stringify(next))
      return next
    })
  }

  const clearCart = () => {
    setItems([])
    localStorage.removeItem('cart')
  }

  return <CartContext.Provider value={{ items, addItem, clearCart }}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used inside CartProvider')
  return ctx
}
