/**
 * Serves the production build and the /api functions together, the way Vercel does, for local checks.
 *   bun run build && DATABASE_URL=postgres://… bun scripts/serve-local.ts [port]
 * Static files come from dist/ (unknown paths fall back to index.html, like the SPA rewrite in vercel.json);
 * /api/pnl, /api/stats and /api/sync run the same handlers as on Vercel.
 */
import { GET as pnl } from '../api/pnl'
import { GET as stats } from '../api/stats'
import { GET as syncNow } from '../api/sync'

const port = Number(process.argv[2] ?? 4173)
const routes: Record<string, (req: Request) => Promise<Response>> = { '/api/pnl': pnl, '/api/stats': () => stats(), '/api/sync': syncNow }

Bun.serve({
  port,
  async fetch(req) {
    const { pathname } = new URL(req.url)
    const route = routes[pathname]
    if (route) return route(req)
    if (pathname.startsWith('/api/')) return Response.json({ error: 'not found' }, { status: 404 })
    const file = Bun.file(`dist${pathname}`)
    return (await file.exists()) && pathname !== '/' ? new Response(file) : new Response(Bun.file('dist/index.html'))
  },
})
console.log(`http://localhost:${port}`)
