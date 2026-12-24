import Link from 'next/link'
import type { ReactNode } from 'react'

export const metadata = { title: 'Next shop' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link className="to-checkout" href="/checkout">Checkout</Link>
        </nav>
        {children}
      </body>
    </html>
  )
}
