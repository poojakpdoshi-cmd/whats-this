import { useEffect, useState } from 'react'
import { addItem, cartTotal, MENU, type CartItem } from './cart'
import { deleteOrders, orderCount, placeOrder } from './orders'

function Checkout({ cart, onDone }: { cart: CartItem[]; onDone: () => void }) {
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  async function pay() {
    setSending(true)
    try {
      await placeOrder(cart)
      setMessage('Order placed. Thank you!')
      onDone()
    } catch {
      setMessage('Something went wrong. Please try again.')
    }
    setSending(false)
  }
  return (
    <section>
      <button className="pay" onClick={pay} disabled={sending}>{sending ? 'Sending...' : 'Place order'}</button>
      <p role="status">{message}</p>
    </section>
  )
}

export function App() {
  const [cart, setCart] = useState<CartItem[]>([{ name: 'Masala chai', price: 15, qty: 2 }])
  const [orders, setOrders] = useState(0)
  const refresh = () => orderCount().then(setOrders)
  useEffect(() => { refresh() }, [])
  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 420, margin: '40px auto', lineHeight: 1.6 }}>
      <h1>Chai stall</h1>
      <ul>
        {cart.map((item) => <li key={item.name}>{item.qty} x {item.name}</li>)}
      </ul>
      <p>Total: Rs {cartTotal(cart)}</p>
      <button onClick={() => setCart(addItem(cart, MENU[1]))}>Add samosa</button>{' '}
      <button onClick={() => setCart([])}>Empty the cart</button>
      <Checkout cart={cart} onDone={refresh} />
      <hr />
      <p>Orders so far: {orders}</p>
      <button onClick={() => { deleteOrders().then(refresh) }}>Delete all orders</button>
    </main>
  )
}
