import { useEffect, useState } from 'react'
import { loadNotes, pay, save } from './api'
import { Profile } from './Profile'

function Pay() {
  const [message, setMessage] = useState('')
  async function buy() {
    console.log('buying')
    await pay()
    setMessage('Paid. Thank you!')
  }
  return <section><button className="buy rounded bg-blue-600 px-4 py-2 text-white" onClick={buy}>Pay Rs 30</button><p>{message}</p></section>
}

function Save() {
  const [state, setState] = useState('')
  async function keep() {
    setState('Saving...')
    try { await save('Asha'); setState('Saved') } catch { setState('Could not save. Please try again.') }
  }
  return <section><button className="keep rounded border px-4 py-2" disabled={state === 'Saving...'} onClick={keep}>Save my name</button><p>{state}</p></section>
}

export function App() {
  const [notes, setNotes] = useState<string[]>([])
  const [user, setUser] = useState<any>({ name: 'Asha' })
  useEffect(() => { loadNotes().then(setNotes) }, [])
  return (
    <main className="p-4">
      <h2 className="title text-2xl font-bold">My notes</h2>
      <ul className="list">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
      <Pay />
      <Save />
      <Profile user={user} />
      <button className="crash rounded border px-4 py-2" onClick={() => setUser(undefined)}>Log out</button>
      <button className="dead rounded border px-4 py-2">Share</button>
      <button className="tiny" style={{ width: 14, height: 14, padding: 0 }} onClick={() => setNotes([])}>x</button>
      <div className="wide" style={{ width: 600 }}>A box that is too wide</div>
      <p className="pale" style={{ color: '#ccc', background: '#fff' }}>Lorem ipsum dolor sit amet</p>
      <img className="photo" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="40" height="40" />
      <input className="name" placeholder="Your name" />
      <a className="nowhere" href="#">Terms</a>
    </main>
  )
}
