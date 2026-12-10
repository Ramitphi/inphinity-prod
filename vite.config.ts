import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { SITE_PATHS } from './src/site/i18n'
import { llmsFullTxt, llmsTxt } from './src/site/llms'
import { ALL_PAGES } from './src/site/pages'
import { outFile, renderPage, sitemap } from './src/site/render'

/**
 * Dev server routing for the split site (DECISIONS §51, §52): `/`, `/learn/...` and their translations (`/es`, `/pt-br`,
 * `/id`, ...) are the static marketing pages, rendered on request from src/site; every other page route is the app
 * (app.html). In a build, the same plugin writes those pages as files (index.html, learn/.../index.html,
 * es/aprende/.../index.html) plus sitemap.xml, llms.txt and llms-full.txt; vercel.json sends other routes to app.html.
 */
function siteRoutes(): Plugin {
  return {
    name: 'inphinity-site-routes',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { route(req, res, next).catch((e: unknown) => { server.config.logger.error(String(e)); next() }) })
      const route = async (req: import('http').IncomingMessage, res: import('http').ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const accept = req.headers.accept ?? ''
        if (req.method !== 'GET' || !accept.includes('text/html')) return next()
        const p = url.pathname.replace(/\/+$/, '') || '/'
        if (SITE_PATHS.includes(p)) {
          // Loaded through Vite on each request, so edits to the copy show without a restart.
          const pages = await server.ssrLoadModule('/src/site/pages.ts') as typeof import('./src/site/pages')
          const { renderPage } = await server.ssrLoadModule('/src/site/render.ts') as typeof import('./src/site/render')
          const page = pages.pageAt(p)
          if (page) {
            const html = await server.transformIndexHtml(req.url ?? '/', renderPage(page, { css: [], js: '/src/site/main.ts' }))
            res.setHeader('content-type', 'text/html; charset=utf-8')
            return res.end(html)
          }
        }
        if (!/\.[a-z0-9]+$/i.test(p) && !p.startsWith('/api/') && !p.startsWith('/@')) req.url = '/app.html'
        next()
      }
    },
    // Build: write each marketing page, the sitemap and llms.txt next to the app; pages link the site script and CSS.
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry && c.facadeModuleId?.endsWith('src/site/main.ts'))
      if (!entry || entry.type !== 'chunk') return // not this build (e.g. a library or test build)
      const css = [...(entry.viteMetadata?.importedCss ?? [])].map((f) => `/${f}`)
      if (!css.length) this.error('the site entry has no stylesheet; src/site/main.ts must import site.css')
      for (const page of ALL_PAGES) {
        this.emitFile({ type: 'asset', fileName: outFile(page.path), source: renderPage(page, { js: `/${entry.fileName}`, css }) })
      }
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() })
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: llmsTxt() })
      this.emitFile({ type: 'asset', fileName: 'llms-full.txt', source: llmsFullTxt() })
    },
  }
}

export default defineConfig({
  plugins: [react(), nodePolyfills(), siteRoutes()],
  build: {
    // The app (app.html) and the marketing site's script; siteRoutes() writes the static pages (DECISIONS §51).
    rollupOptions: {
      input: { app: path.resolve(__dirname, 'app.html'), site: path.resolve(__dirname, 'src/site/main.ts') },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      '@tanstack/react-query',
      'wagmi',
      'wagmi/chains',
      'wagmi/connectors',
      'viem',
      'viem/chains',
      'connectkit',
      'sonner',
      'vite-plugin-node-polyfills/shims/buffer',
      'vite-plugin-node-polyfills/shims/global',
      'vite-plugin-node-polyfills/shims/process',
    ],
  },
  server: {
    allowedHosts: true,
    cors: true,
  },
})
