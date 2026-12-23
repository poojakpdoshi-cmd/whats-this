import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'

export function SignupDialog() {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [done, setDone] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (res.ok) setDone(true)
  }

  return (
    <>
      <Button className="open-signup" onClick={() => setOpen(true)}>Get deals</Button>
      {open &&
        createPortal(
          <div role="dialog" className="fixed inset-0 grid place-items-center bg-black/50">
            <form onSubmit={handleSubmit} className="rounded-lg bg-white p-6">
              <h2>Get our deals</h2>
              <input className="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              <Button type="submit" className="signup">Sign up</Button>
              {done && <p className="thanks">Thanks!</p>}
            </form>
          </div>,
          document.body,
        )}
    </>
  )
}
