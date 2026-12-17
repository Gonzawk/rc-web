import { canonicalProductPath, canonicalModelPath } from '../src/utils/seo.js'

export function validateSiteOrigin(value, httpsOnly = true) {
  try {
    const url = new URL(String(value || '').trim())
    if ((httpsOnly ? url.protocol !== 'https:' : !['https:', 'http:'].includes(url.protocol)) ||
        url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error()
    return url.origin
  } catch {
    throw new Error('SEO: configurar un origen ' + (httpsOnly ? 'HTTPS' : 'HTTP/HTTPS') + ' sin rutas, parámetros ni credenciales.')
  }
}
const xml = value => String(value).replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char])

export async function collectSitemapPaths({ apiOrigin, fetchImpl = fetch } = {}) {
  const paths = new Set(['/', '/catalogo', '/motos'])
  if (!apiOrigin) return [...paths]
  const base = validateSiteOrigin(apiOrigin, false)
  const add = path => {
    if (path) paths.add(path)
    if (paths.size > 50000) throw new Error('SEO: el sitemap supera 50.000 URLs; dividir en varios archivos antes de publicar.')
  }
  const get = async path => {
    const response = await fetchImpl(base + path, { signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' } })
    if (!response.ok) throw new Error('SEO: la API pública respondió ' + response.status + ' en ' + path)
    return await response.json()
  }
  // Respeta el máximo real de 48 referencias establecido en PublicCatalogController.
  let totalPages = 1
  for (let page = 1; page <= totalPages; page += 1) {
    const response = await get('/api/public/catalogo/productos/paginados?pagina=' + page + '&tamanio=48')
    if (!Array.isArray(response?.items) || !Number.isInteger(response.totalPaginas) || response.totalPaginas < 0 || response.totalPaginas > 1042 || (response.pagina != null && response.pagina !== page)) {
      throw new Error('SEO: respuesta paginada inválida o catálogo por encima del límite del sitemap.')
    }
    totalPages = response.totalPaginas
    for (const item of response.items) {
      if (item.activo === false || item.publicado === false) continue
      add(canonicalProductPath({ id: item.id, slug: item.slug }))
    }
  }
  const models = await get('/api/public/modelos-moto')
  if (!Array.isArray(models)) throw new Error('SEO: respuesta inválida del catálogo de modelos.')
  for (const model of models) if (model.activo !== false) add(canonicalModelPath(model))
  return [...paths]
}
export function sitemapXml(origin, paths) {
  const entries = [...new Set(paths)].map(path => '  <url><loc>' + xml(new URL(path, origin).href) + '</loc></url>')
  if (entries.length > 50000) throw new Error('SEO: máximo 50.000 URLs por sitemap.')
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + entries.join('\n') + '\n</urlset>\n'
}
export function robotsTxt(origin, indexable = true) {
  // Permite rastrear noindex de la aplicación; robots.txt no sirve para proteger rutas.
  return 'User-agent: *\nAllow: /\n' + (indexable ? '\nSitemap: ' + origin + '/sitemap.xml\n' : '')
}
