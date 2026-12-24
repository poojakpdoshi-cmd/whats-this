// A pretend database with the same shape as Prisma's.
const table = <T>() => {
  const rows: T[] = []
  return {
    async create({ data }: { data: T }) { rows.push(data); return data },
    async findMany() { return rows },
    async count() { return rows.length },
  }
}

export const db = {
  subscriber: table<{ email: string }>(),
  like: table<{ productId: string }>(),
  order: table<{ item: string }>(),
}

export async function listProducts() {
  return [{ id: 'rye', name: 'Rye loaf' }, { id: 'bun', name: 'Milk bun' }]
}
