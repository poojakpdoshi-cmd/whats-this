import { create } from 'zustand'

type Wishlist = { ids: string[]; toggle: (id: string) => void }

export const useWishlist = create<Wishlist>((set) => ({
  ids: [],
  toggle: (id) => set((s) => ({ ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id] })),
}))
