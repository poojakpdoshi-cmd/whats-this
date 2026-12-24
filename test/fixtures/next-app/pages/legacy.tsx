import Head from 'next/head'
import { useState } from 'react'

export default function Legacy() {
  const [done, setDone] = useState(false)

  async function send() {
    const res = await fetch('/api/feedback', { method: 'POST' })
    setDone(res.ok)
  }

  return (
    <main>
      <Head>
        <title>An older page</title>
        <link rel="icon" href="/icon.svg" />
      </Head>
      <h1>An older page</h1>
      <button className="send" onClick={send}>Send feedback</button>
      {done && <p className="done">Sent</p>}
    </main>
  )
}
