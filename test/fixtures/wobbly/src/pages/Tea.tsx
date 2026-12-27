import { useParams } from 'react-router-dom'

export function Tea() {
  const { id } = useParams()
  return <main><h1>Tea number {id}</h1><p>Strong and sweet.</p></main>
}
