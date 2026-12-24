import type { NextApiRequest, NextApiResponse } from 'next'
import { db } from '../../lib/db'

export default async function handler(_req: NextApiRequest, res: NextApiResponse) {
  await db.like.create({ data: { productId: 'feedback' } })
  res.status(200).json({ ok: true })
}
