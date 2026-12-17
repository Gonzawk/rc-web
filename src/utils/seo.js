/** SEO público: valores compartidos por la aplicación, el HTML y el sitemap. */
export const SITE_NAME = 'RC Repuestos y Accesorios'
export const HOME_TITLE = 'Repuestos y accesorios de moto en Recreo, Catamarca | RC Repuestos'
export const HOME_DESCRIPTION = 'RC Repuestos y Accesorios en Recreo, La Paz, Catamarca, Argentina. Repuestos de moto, accesorios, cubiertas y competición. Venta minorista y mayorista.'
export const KEYWORDS = 'Recreo, La Paz, Catamarca, Argentina, repuestos de moto, accesorios de moto, moto, motos, cubiertas, repuestos, competición'
export const DEFAULT_IMAGE = '/og-rc-repuestos.jpg'
export const INDEX_ROBOTS = 'index,follow,max-image-preview:large'
export const PRIVATE_ROBOTS = 'noindex,nofollow'
export const NOINDEX_FOLLOW = 'noindex,follow'

// El backend genera slugs ASCII a partir del nombre. Aceptamos también GUID como fallback.
export function validSlug(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,200}$/i.test(value)
}

export function canonicalProductPath(product) {
  const segment = validSlug(product?.slug) ? product.slug : validSlug(product?.id) ? product.id : null
  return segment ? '/producto/' + encodeURIComponent(segment) : null
}
export function canonicalModelPath(model) {
  return validSlug(model?.slug) ? '/motos/' + encodeURIComponent(model.slug) : null
}
export function cleanText(value, max = 160) {
  const text = String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return text.slice(0, max - 1).replace(/\s+\S*$/, '').trimEnd() + '…'
}
const titleWithBrand = value => cleanText(value, 76) + ' | RC Repuestos'
const absolute = (origin, path) => new URL(path, origin).href
function publicImage(value, origin) {
  if (!value) return absolute(origin, DEFAULT_IMAGE)
  try {
    const url = new URL(value, origin)
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === origin)) return url.href
  } catch { /* mantener imagen institucional */ }
  return absolute(origin, DEFAULT_IMAGE)
}
export function homeStructuredData(origin) {
  const url = absolute(origin, '/')
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': url + '#organizacion',
        name: SITE_NAME, url,
        logo: absolute(origin, '/icon-512.png'),
        description: HOME_DESCRIPTION,
        address: { '@type': 'PostalAddress', addressLocality: 'Recreo', addressRegion: 'Catamarca', addressCountry: 'AR' }
      },
      { '@type': 'WebSite', '@id': url + '#web', name: SITE_NAME, alternateName: 'RC Repuestos', url, inLanguage: 'es-AR', publisher: { '@id': url + '#organizacion' } }
    ]
  }
}
function breadcrumbs(origin, entries) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: entries.map(([name, path], index) => ({
      '@type': 'ListItem', position: index + 1, name, item: absolute(origin, path)
    }))
  }
}
export function isDelegatedSeoPath(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/'
  return path === '/catalogo' || path === '/store' || /^\/(?:motos|producto|p)\/[^/]+$/.test(path)
}
export function catalogPageInfo(search = '') {
  const params = new URLSearchParams(search)
  const facets = ['q', 'categoria', 'subcategoria', 'marca', 'orden']
  const filtered = facets.some(key => Boolean(params.get(key)?.trim()))
  const raw = params.get('pagina')
  const valid = raw === null || (/^[1-9]\d*$/.test(raw) && Number(raw) <= 100000)
  return { filtered, valid, page: valid && raw !== null ? Number(raw) : 1 }
}
export function pageMetadata({ pathname = '/', search = '', origin, product = null, model = null,
  notFound = false, totalPages = null, showPrices = false, indexable = true }) {
  const path = pathname.replace(/\/+$/, '') || '/'
  const base = {
    title: HOME_TITLE, description: HOME_DESCRIPTION, keywords: KEYWORDS,
    robots: INDEX_ROBOTS, canonical: null, image: absolute(origin, DEFAULT_IMAGE),
    imageAlt: 'RC Repuestos y Accesorios', type: 'website', structured: null
  }
  let result = base
  const noindex = (title, description, robots = NOINDEX_FOLLOW) => ({
    ...base, title: titleWithBrand(title), description, robots, keywords: null
  })
  if (path === '/') {
    result = { ...base, canonical: absolute(origin, '/'), structured: homeStructuredData(origin) }
  } else if (path === '/motos') {
    result = {
      ...base, title: titleWithBrand('Repuestos por modelo de moto en Catamarca'),
      description: 'Encontrá repuestos y accesorios compatibles con tu moto. Elegí marca y modelo en el catálogo online de RC Repuestos, Recreo, Catamarca.',
      canonical: absolute(origin, '/motos'),
      structured: breadcrumbs(origin, [['Inicio', '/'], ['Motos por modelo', '/motos']])
    }
  } else if (path === '/catalogo' || path === '/store' || /^\/motos\/[^/]+$/.test(path)) {
    const byModel = path.startsWith('/motos/')
    const { filtered, valid, page } = catalogPageInfo(search)
    const modelPath = byModel ? canonicalModelPath(model) : '/catalogo'
    const label = model ? cleanText([model.marca, model.nombre].filter(Boolean).join(' '), 70) : ''
    const title = byModel && label ? 'Repuestos para ' + label : byModel ? 'Repuestos por modelo de moto' : 'Catálogo de repuestos y accesorios de moto'
    const description = byModel && label
      ? cleanText('Encontrá repuestos y accesorios compatibles con ' + label + ' en RC Repuestos, Recreo, Catamarca. Consultá disponibilidad y precios online.')
      : 'Explorá repuestos de moto, accesorios, cubiertas y competición. Consultá precios, marcas y disponibilidad en RC Repuestos, Catamarca.'
    const unavailablePage = Number.isInteger(totalPages) && (page > Math.max(1, totalPages))
    if (notFound || !valid || unavailablePage) {
      result = noindex('Catálogo no disponible', 'No encontramos esta selección del catálogo.')
    } else if (filtered) {
      // Evita indexar combinaciones de filtros y búsquedas internas, pero deja rastrear las fichas.
      result = noindex(title + ' — búsqueda', description)
    } else {
      const canonicalPath = modelPath && (page > 1 ? modelPath + '?pagina=' + page : modelPath)
      result = {
        ...base, title: titleWithBrand(title + (page > 1 ? ' · Página ' + page : '')), description,
        canonical: canonicalPath ? absolute(origin, canonicalPath) : null,
        structured: modelPath ? breadcrumbs(origin, byModel ? [['Inicio', '/'], ['Motos por modelo', '/motos'], [label || 'Modelo', modelPath]] : [['Inicio', '/'], ['Catálogo', '/catalogo']]) : null
      }
    }
  } else if (/^\/(?:producto|p)\/[^/]+$/.test(path)) {
    if (notFound || (product && (product.active === false || product.published === false))) {
      result = noindex('Producto no encontrado', 'El producto no está disponible en el catálogo.')
    } else if (product && canonicalProductPath(product)) {
      const canonicalPath = canonicalProductPath(product)
      const label = cleanText(product.name, 70) || 'Repuesto de moto'
      const image = publicImage(product.image, origin)
      const description = cleanText([cleanText(product.description) || label + ' para motos.', product.brand && 'Marca: ' + product.brand + '.', 'RC Repuestos, Recreo, Catamarca.'].filter(Boolean).join(' '))
      const structure = breadcrumbs(origin, [['Inicio', '/'], ['Catálogo', '/catalogo'], [label, canonicalPath]])
      result = {
        ...base, title: titleWithBrand(label), description, canonical: absolute(origin, canonicalPath),
        image, imageAlt: label, type: 'product', structured: structure
      }
      // Solo una variante con precio público: coincide exactamente con el precio de la ficha.
      // Las variantes múltiples y precios a consultar no inventan ofertas ni valoraciones.
      const variants = (product.variants || []).filter(v => v.active !== false && v.available !== false)
      const variant = variants.length === 1 ? variants[0] : null
      const price = Number(variant?.price)
      if (showPrices && variant && Number.isFinite(price) && price > 0 && image !== absolute(origin, DEFAULT_IMAGE)) {
        const item = {
          '@type': 'Product', name: label, description, image,
          ...(product.brand ? { brand: { '@type': 'Brand', name: cleanText(product.brand, 100) } } : {}),
          ...(variant.sku ? { sku: String(variant.sku) } : {}),
          offers: { '@type': 'Offer', url: result.canonical, priceCurrency: 'ARS', price: price.toFixed(2),
            availability: Number(variant.availableStock) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' }
        }
        result.structured = { '@context': 'https://schema.org', '@graph': [
          { '@type': structure['@type'], itemListElement: structure.itemListElement }, item
        ] }
      }
    } else {
      // No publicar un canonical falso o un noindex por un fallo temporal de red.
      result = { ...base, title: titleWithBrand('Repuestos de moto'), description: 'Consultá los detalles y la disponibilidad de este repuesto en el catálogo.' }
    }
  } else if (path === '/carrito' || path === '/checkout' || /^\/seguimiento(?:\/|$)/.test(path)) {
    result = noindex(path === '/carrito' ? 'Tu carrito' : path === '/checkout' ? 'Finalizar pedido' : 'Seguimiento de pedido', 'Área de gestión de tu pedido.', PRIVATE_ROBOTS)
  } else {
    // Incluye la ruta de login personalizada, el panel administrativo y rutas desconocidas.
    result = noindex('RC Repuestos', 'Página de RC Repuestos y Accesorios.', PRIVATE_ROBOTS)
  }
  return indexable ? result : { ...result, robots: PRIVATE_ROBOTS, canonical: null, structured: null }
}
