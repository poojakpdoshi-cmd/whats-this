import type { NextConfig } from 'next'
import withWhatsThis from 'whats-this/next'

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: '/help', destination: '/thanks' }]
  },
}

export default withWhatsThis(nextConfig)
