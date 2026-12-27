import { useState } from 'react'
import { Join } from '../parts/Join'
import { Feedback } from '../parts/Feedback'
import { Badge } from '../parts/Badge'

const shop = import.meta.env.VITE_SHOP_NAME
const key = import.meta.env.MAPS_KEY

export function Home() {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  async function leave() {
    await fetch('/api/leave', { method: 'POST', body: JSON.stringify({ id: 1 }) })
    setOpen(false)
    setNote('You left the club.')
  }
  return (
    <main data-map={key}>
      <h1>{shop ?? 'Chai club'}</h1>
      <Badge />
      <Join />
      <Feedback />
      <button className="read" onClick={() => fetch('/api/read-all').then(() => setNote('All read.'))}>Mark all as read</button>
      <button className="leave" onClick={() => setOpen(true)}>Leave the club</button>
      {open && <div role="dialog"><p>Are you sure?</p><button className="sure" onClick={leave}>Yes, leave</button><button onClick={() => setOpen(false)}>Stay</button></div>}
      <p>{note}</p>
    </main>
  )
}
