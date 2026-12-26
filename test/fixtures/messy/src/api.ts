export const LOCAL = 'http://localhost:4000/api'

export async function loadNotes(): Promise<string[]> {
  const res = await fetch('/api/notes')
  return (await res.json()).notes
}

export async function pay() {
  await fetch('/api/pay', { method: 'POST', body: JSON.stringify({ total: 30 }) })
}

export async function save(name: string) {
  const res = await fetch('/api/save', { method: 'POST', body: JSON.stringify({ name }) })
  if (!res.ok) throw new Error('not saved')
}
