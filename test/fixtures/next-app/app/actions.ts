'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'

export async function subscribe(formData: FormData) {
  await db.subscriber.create({ data: { email: String(formData.get('email')) } })
  revalidatePath('/')
  redirect('/thanks')
}

export async function likeProduct(id: string) {
  await db.like.create({ data: { productId: id } })
  revalidatePath('/')
  return db.like.count()
}
