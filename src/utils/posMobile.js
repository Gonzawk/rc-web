// Filtros de presentación del catálogo administrativo; no intervienen en precios ni stock.
const searchable = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export function mobileCatalogOptions(references, field) {
  if (!['category', 'brand'].includes(field)) return []
  return [...new Set(references.map(r => String((field === 'brand' ? r.brand : r.product?.category) ?? '').trim()).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
}
export function filterMobileReferences(references, { query = '', category = '', brand = '' } = {}) {
  const tokens = searchable(query).split(/\s+/).filter(Boolean)
  return references.filter(r => {
    if (category && String(r.product?.category || '').trim() !== category) return false
    if (brand && String(r.brand || '').trim() !== brand) return false
    const haystack = searchable([
      r.productName, r.variantName, r.sku, r.barcode, r.brand,
      r.product?.category, r.product?.subcategory, r.product?.oemCode
    ].filter(Boolean).join(' '))
    return tokens.every(token => haystack.includes(token))
  })
}
