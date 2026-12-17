// Generación local reutilizada por descargar, imprimir y compartir.
import { commercialFileName } from './commercialDocument'

export async function createCommercialFile(model, signal) {
  const [module, response] = await Promise.all([
    import('./commercialPdf'),
    fetch(import.meta.env.BASE_URL + 'rc-logo-transparent.png', { credentials: 'same-origin', signal })
  ])
  if (!response.ok) throw new Error('No se pudo cargar el logo del negocio. Reintentá.')
  const logo = new Uint8Array(await response.arrayBuffer())
  if (signal?.aborted) throw new DOMException('Operación cancelada.', 'AbortError')
  const doc = module.createCommercialPdf(model, logo)
  return new File([doc.output('blob')], commercialFileName(model), { type: 'application/pdf' })
}

export function downloadCommercialFile(file) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url; a.download = file.name
  try { document.body.appendChild(a); a.click() }
  finally {
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}
