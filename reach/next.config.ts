import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  turbopack: { root: path.resolve(__dirname) },
  // Prisma ships engines for every database and for edge hosting. We only use the native Postgres one, and Vercel stores a copy per deployment.
  outputFileTracingExcludes: { '/**': ['node_modules/@prisma/client/runtime/*wasm*', 'node_modules/.prisma/client/*wasm*'] },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
