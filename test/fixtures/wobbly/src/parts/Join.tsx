import { useState } from 'react'

export function Join() {
  const [name, setName] = useState('')
  const [mail, setMail] = useState('')
  const [cups, setCups] = useState('1')
  async function join(e: React.FormEvent) {
    e.preventDefault()
    const body = JSON.stringify({ name, mail, cups })
    setName('')
    setMail('')
    await fetch('/api/join', { method: 'POST', body })
  }
  return (
    <form className="join" onSubmit={join}>
      <label>Name <input name="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Email <input name="email" value={mail} onChange={(e) => setMail(e.target.value)} /></label>
      <label>Cups a day <input type="number" value={cups} onChange={(e) => setCups(e.target.value)} /></label>
      <button>Join the club</button>
    </form>
  )
}
