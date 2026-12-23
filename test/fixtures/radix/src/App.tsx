import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTrigger, DialogClose, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'

export default function App() {
  const [name, setName] = useState('')
  const [saved, setSaved] = useState(false)

  async function saveProfile() {
    await fetch('/api/profile', { method: 'PUT', body: JSON.stringify({ name }) })
    setSaved(true)
  }

  return (
    <main className="p-8 space-y-4">
      <h1 className="text-2xl font-bold">Settings</h1>
      <Button asChild variant="outline">
        <a href="https://example.com/help" className="help">Help</a>
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button className="edit">Edit profile</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription>Change your name.</DialogDescription>
          <input className="name border" value={name} onChange={(e) => setName(e.target.value)} />
          <Button className="save" onClick={saveProfile}>Save</Button>
          <DialogClose asChild>
            <Button variant="outline" className="cancel">Cancel</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
      {saved && <p className="saved">Saved!</p>}
    </main>
  )
}
