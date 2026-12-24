import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export async function GET() {
  return NextResponse.json(await db.order.findMany())
}

export async function POST(request: Request) {
  const { item } = await request.json()
  const order = await db.order.create({ data: { item } })
  return NextResponse.json(order, { status: 201 })
}
