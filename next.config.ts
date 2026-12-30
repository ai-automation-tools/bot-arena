import type {NextConfig} from 'next';

// `npm run build:pages` sets NEXT_PUBLIC_DEMO=1: a static export of the replay demo for GitHub Pages,
// served under PAGES_BASE_PATH (e.g. /bot-arena), with the server-only routes left out of the build.
const isDemo = process.env.NEXT_PUBLIC_DEMO === '1';

// Sent with every page and API answer. Without frame-ancestors any site could show the arena inside a frame and
// trick clicks onto it; only pages on this machine may frame it (a local watch page on another port, say).
// nosniff stops a browser guessing a download's type, and the referrer policy keeps match URLs off other sites.
export const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self' http://localhost:* http://127.0.0.1:*" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Code bots run in a worker thread that `require`s chess.js at run time (src/lib/arena/agents.ts), so it
  // has to stay a real package in node_modules, including in the Docker image's standalone output.
  serverExternalPackages: ['chess'],
  // `next dev` refuses its hot-reload socket to any host but localhost; the hosts you serve the arena
  // under (ARENA_ALLOWED_HOSTS) get it too, or a browser there retries the socket every second.
  allowedDevOrigins: (process.env.ARENA_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean),
  // The Docker build sets NEXT_OUTPUT=standalone: a self-contained server.js with only the modules it needs.
  ...(process.env.NEXT_OUTPUT === 'standalone' && { output: 'standalone' as const }),
  // `npm run examples:test` runs a second arena beside your dev server; it needs its own build folder.
  ...(process.env.NEXT_DIST_DIR && { distDir: process.env.NEXT_DIST_DIR }),
  // A static export has no server to send headers, so the Pages demo goes without (and Next refuses the option).
  ...(!isDemo && { headers: async () => [{ source: '/:path*', headers: securityHeaders }] }),
  ...(isDemo && {
    output: 'export',
    // The demo build moves the server routes aside, so tests that import them don't resolve. Types are
    // checked by `tsc` and the normal build, on the whole tree.
    typescript: { ignoreBuildErrors: true },
    basePath: process.env.PAGES_BASE_PATH || '',
    trailingSlash: true,
  }),
};

export default nextConfig;
