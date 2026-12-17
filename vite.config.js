import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { collectSitemapPaths, robotsTxt, sitemapXml, validateSiteOrigin } from './scripts/seoSitemap.js'
import { homeStructuredData, INDEX_ROBOTS, PRIVATE_ROBOTS } from './src/utils/seo.js'

// SITE_URL: origen público canónico HTTPS. SEO_API_URL: API pública opcional para
// completar el sitemap con productos y modelos publicados en el momento del build.
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const raw = (env.SITE_URL || env.VITE_RC_DOMAIN || '').trim()
  let origin
  if (command === 'build') {
    try { origin = validateSiteOrigin(raw) }
    catch { throw new Error('SEO: configurar SITE_URL con el dominio público HTTPS (ej.: https://tudominio.com.ar)') }
  } else {
    origin = raw ? validateSiteOrigin(raw, false) : 'http://localhost:5173'
  }
  const indexable = String(env.SEO_INDEXABLE ?? 'true').trim().toLowerCase() !== 'false'
  return {
    build: {
      rollupOptions: {
        output: {
          // React estable en caché; evita aumentar el chunk inicial de la tienda con cada parche.
          manualChunks(id) {
            if (/\/node_modules\/(?:react|react-dom|react-router|react-router-dom|scheduler|@remix-run\/router)\//.test(id)) return 'react-vendor'
          }
        }
      }
    },
    plugins: [
      react(),
      {
        name: 'rc-seo',
        transformIndexHtml(html) {
          // Evita inflar el HTML con contenido de usuarios; JSON-LD institucional estático.
          const jsonLd = indexable ? JSON.stringify(homeStructuredData(origin)).replace(/</g, '\\u003c') : '{}'
          return html.replaceAll('__SITE_ORIGIN__', origin)
            .replaceAll('__SEO_INDEXABLE__', String(indexable))
            .replaceAll('__SEO_ROBOTS__', indexable ? INDEX_ROBOTS : PRIVATE_ROBOTS)
            .replaceAll('__SEO_HOME_JSONLD__', jsonLd)
        },
        async generateBundle() {
          if (command !== 'build') return
          this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(origin, indexable) })
          if (!indexable) return
          const apiOrigin = (env.SEO_API_URL || '').trim()
          let paths
          try { paths = await collectSitemapPaths({ apiOrigin }) }
          catch (error) { this.error('No se pudo generar el sitemap completo: ' + error.message) }
          if (!apiOrigin) this.warn('SEO_API_URL no configurada: sitemap base (inicio, catálogo y modelos). Para producción, configurar API pública y reconstruir.')
          this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml(origin, paths) })
          this.info('SEO: sitemap con ' + paths.length + ' URLs canónicas.')
        }
      }
    ]
  }
})
