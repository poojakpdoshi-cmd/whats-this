import { useEffect, useState } from 'react'
import { Badge } from '../parts/Badge'

export function Orders() {
  const [orders, setOrders] = useState<string[]>([])
  useEffect(() => { fetch('/api/orders').then((r) => (r.ok ? r.json() : [])).then(setOrders) }, [])
  return <main><h1>My orders</h1><Badge /><p>{orders.length} orders</p></main>
}
