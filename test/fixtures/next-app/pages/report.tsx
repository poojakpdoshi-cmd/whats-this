import { useState } from 'react'
import type { GetServerSideProps } from 'next'
import { db } from '../lib/db'

export const getServerSideProps: GetServerSideProps = async ({ query }) => {
  if (query.old) return { redirect: { destination: '/thanks', permanent: false } }
  const orders = await db.order.findMany()
  return { props: { count: orders.length } }
}

function Total({ box }: { box: { total: number } }) {
  return <p className="total">{box.total} in all</p>
}

export default function Report({ count }: { count: number }) {
  const [box, setBox] = useState<any>({ total: count })
  return (
    <main>
      <h1 className="count">{count} orders today</h1>
      <Total box={box} />
      <button className="empty" onClick={() => setBox(null)}>Empty the box</button>
    </main>
  )
}
