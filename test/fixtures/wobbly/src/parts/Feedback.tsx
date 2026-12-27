import { useState } from 'react'

export function Feedback() {
  const [text, setText] = useState('')
  const [says, setSays] = useState('')
  const [busy, setBusy] = useState(false)
  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return setSays('Write a few words first.')
    setBusy(true)
    const res = await fetch('/api/feedback', { method: 'POST', body: JSON.stringify({ text }) })
    setBusy(false)
    if (!res.ok) return setSays('Could not send it. Please try again.')
    setText('')
    setSays('Thank you!')
  }
  return (
    <form className="feedback" onSubmit={send} style={{ overflowWrap: 'anywhere' }}>
      <label>Tell us <textarea value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button disabled={busy}>Send feedback</button>
      <p>{says}</p>
    </form>
  )
}
