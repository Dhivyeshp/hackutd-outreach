import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  turbopack: { root: path.resolve(__dirname) },
  poweredByHeader: false,
  // Which release a page came from, so one left open can tell when there is a newer one (lib/new-version.ts).
  env: { SPARK_BUILD: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? '' },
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
      // Pages only: files and pictures out of emails bring a stricter one of their own.
      { source: '/((?!api/).*)', headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" }] },
    ];
  },
};

export default nextConfig;
