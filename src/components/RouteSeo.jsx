import { useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { pageMetadata, isDelegatedSeoPath, DEFAULT_IMAGE } from '../utils/seo'

const meta = (attribute, key, value) => {
  const selector = 'meta[' + attribute + '="' + key + '"]'
  const existing = [...document.head.querySelectorAll(selector)]
  if (value == null) { existing.forEach(el => el.remove()); return }
  const node = existing.shift() || document.createElement('meta')
  existing.forEach(el => el.remove())
  node.setAttribute(attribute, key)
  node.setAttribute('content', String(value))
  if (!node.isConnected) document.head.appendChild(node)
}
export function usePageSeo(data = {}, enabled = true) {
  const location = useLocation()
  const origin = document.querySelector('meta[name="rc-site-origin"]')?.content || window.location.origin
  const indexable = document.querySelector('meta[name="rc-indexable"]')?.content !== 'false'
  const values = enabled ? pageMetadata({ pathname: location.pathname, search: location.search, origin, indexable, ...data }) : null
  const serialized = values && JSON.stringify(values)
  useLayoutEffect(() => {
    if (!serialized) return
    const seo = JSON.parse(serialized)
    document.title = seo.title
    meta('name', 'description', seo.description)
    meta('name', 'keywords', seo.keywords)
    meta('name', 'robots', seo.robots)
    meta('property', 'og:title', seo.title)
    meta('property', 'og:description', seo.description)
    meta('property', 'og:type', seo.type)
    meta('property', 'og:url', seo.canonical)
    meta('property', 'og:image', seo.image)
    meta('property', 'og:image:secure_url', seo.image.startsWith('https:') ? seo.image : null)
    meta('property', 'og:image:alt', seo.imageAlt)
    // Las dimensiones institucionales solo se conocen para la imagen por defecto.
    const institutional = seo.image === new URL(DEFAULT_IMAGE, origin).href
    meta('property', 'og:image:width', institutional ? '1200' : null)
    meta('property', 'og:image:height', institutional ? '630' : null)
    meta('name', 'twitter:title', seo.title)
    meta('name', 'twitter:description', seo.description)
    meta('name', 'twitter:image', seo.image)
    meta('name', 'twitter:image:alt', seo.imageAlt)
    const links = [...document.head.querySelectorAll('link[rel="canonical"]')]
    if (seo.canonical) {
      const link = links.shift() || document.createElement('link')
      link.rel = 'canonical'; link.href = seo.canonical
      if (!link.isConnected) document.head.appendChild(link)
    }
    links.forEach(link => link.remove())
    const existing = document.getElementById('rc-seo-jsonld')
    if (seo.structured) {
      const script = existing || document.createElement('script')
      script.id = 'rc-seo-jsonld'; script.type = 'application/ld+json'
      script.textContent = JSON.stringify(seo.structured)
      if (!script.isConnected) document.head.appendChild(script)
    } else existing?.remove()
  }, [serialized, origin])
}
// Las fichas y el catálogo administran su metadata con los datos que ya reciben de la API.
export default function RouteSeo() {
  const { pathname } = useLocation()
  usePageSeo({}, !isDelegatedSeoPath(pathname))
  return null
}
