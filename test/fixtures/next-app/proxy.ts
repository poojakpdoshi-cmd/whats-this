import { NextResponse, type NextRequest } from 'next/server'

// Like many real apps: a check in front of every page, with the usual exceptions.
export default function proxy(request: NextRequest) {
  if (request.nextUrl.searchParams.has('blocked')) return NextResponse.redirect(new URL('/thanks', request.url))
  const res = NextResponse.next()
  res.headers.set('x-checked', '1')
  return res
}

export const config = { matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'] }
