export interface PaginationQuery {
  page?: number | string
  limit?: number | string
}

export interface PaginatedResult<T> {
  data: T[]
  total: number
  page: number
  limit: number
  totalPages: number
}

function paginationValues(query: PaginationQuery) {
  const integer = (value: unknown, fallback: number, max: number) => {
    if (typeof value !== 'string' && typeof value !== 'number') return fallback
    if (typeof value === 'string' && !value.trim()) return fallback
    const n = Number(value)
    return Number.isFinite(n) ? Math.min(max, Math.max(1, Math.floor(n))) : fallback
  }
  const limit = integer(query.limit, 20, 100)
  // Prisma's skip is a signed 32-bit integer.
  const page = integer(query.page, 1, Math.floor(2_147_483_647 / limit) + 1)
  return { page, limit }
}

export function paginate(query: PaginationQuery): { skip: number; take: number } {
  const { page, limit } = paginationValues(query)
  return { skip: (page - 1) * limit, take: limit }
}

export function buildPaginatedResult<T>(
  data: T[],
  total: number,
  query: PaginationQuery,
): PaginatedResult<T> {
  const { page, limit } = paginationValues(query)
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) }
}
