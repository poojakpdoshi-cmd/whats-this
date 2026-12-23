import { useState } from 'react'
import { useTheme } from 'next-themes'
import { useToast } from '@/components/ui/use-toast'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'

// Written to look like a typical Lovable page: toasts, a theme switch, a Switch, many state changes.
export default function Index() {
  const { toast } = useToast()
  const { setTheme } = useTheme()
  const [isFocusMode, setIsFocusMode] = useState(false)
  const [focusProgress, setFocusProgress] = useState(0)
  const [sessions, setSessions] = useState<number[]>([])
  const [newItem, setNewItem] = useState('')
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  const [c, setC] = useState(0)

  function toggleFocusMode(on: boolean) {
    setIsFocusMode(on)
    setFocusProgress(0)
    setSessions((s) => [...s, Date.now()])
    setNewItem('')
    setA(1)
    setB(2)
    setC(3)
    toast({ title: on ? 'Focus on' : 'Focus off' })
  }

  return (
    <main>
      <Button className="hello" onClick={() => toast({ title: 'Hi!' })}>Say hi</Button>
      <Button className="dark" onClick={() => setTheme('dark')}>Dark</Button>
      <Switch className="focus" checked={isFocusMode} onCheckedChange={toggleFocusMode} />
      <input className="item" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
    </main>
  )
}
