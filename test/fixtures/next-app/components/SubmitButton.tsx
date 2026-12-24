'use client'

import type { ReactNode } from 'react'
import { useFormStatus } from 'react-dom'

export function SubmitButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus()
  return <button className="subscribe" disabled={pending}>{pending ? 'Saving...' : children}</button>
}
