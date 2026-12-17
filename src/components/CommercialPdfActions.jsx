import { useRef, useState } from 'react'
import { Download, Printer, Loader2, MessageCircle } from 'lucide-react'
import { createCommercialFile, downloadCommercialFile } from '../utils/commercialPdfBrowser'
import '../styles/commercialPdf.css'
import '../styles/commercialWhatsapp.css'


export default function CommercialPdfActions({ kind, disabled = false, getDocument }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [shareModel, setShareModel] = useState(null)
  const [ShareDialog, setShareDialog] = useState(null)
  const shareButton = useRef(null)
  const lock = useRef(false)
  const label = kind === 'sale' ? 'boleta' : 'presupuesto'

  async function generate(action) {
    if (disabled || lock.current || shareModel) return
    lock.current = true
    setBusy(action); setError('')
    let popup = null, url = null
    try {
      // Capturar la cotización o la venta antes de cualquier espera asíncrona.
      const model = getDocument()
      if (action === 'print') {
        popup = window.open('about:blank', '_blank')
        if (!popup) throw new Error('El navegador bloqueó la ventana. Permití ventanas emergentes o descargá el PDF.')
        popup.opener = null
        popup.document.title = 'Preparando documento'
        popup.document.body.textContent = 'Generando el PDF de RC Repuestos…'
      }
      const file = await createCommercialFile(model)
      if (action === 'print') {
        if (popup.closed) throw new Error('Se cerró la ventana de impresión. Volvé a intentarlo.')
        // Visor PDF nativo: permite imprimir con su botón o Ctrl+P.
        url = URL.createObjectURL(file)
        popup.location.replace(url)
        const printUrl = url
        const timer = window.setInterval(() => {
          if (popup.closed) { window.clearInterval(timer); URL.revokeObjectURL(printUrl) }
        }, 5000)
      } else {
        downloadCommercialFile(file)
      }
    } catch (e) {
      if (popup && !popup.closed) popup.close()
      if (url) URL.revokeObjectURL(url)
      setError(e instanceof Error ? e.message : 'No se pudo generar el documento.')
    } finally { lock.current = false; setBusy('') }
  }

  async function openShare() {
    if (disabled || lock.current || shareModel) return
    setError(''); lock.current = true; setBusy('share')
    try {
      const model = getDocument()
      // Cargar la validación de teléfonos solo cuando se solicita compartir.
      const Component = ShareDialog || (await import('./CommercialWhatsappDialog')).default
      setShareDialog(() => Component)
      setShareModel(model)
    } catch (e) { setError(e.message || 'No se pudo preparar el documento.') }
    finally { lock.current = false; setBusy('') }
  }

  function closeShare() {
    setShareModel(null)
    window.requestAnimationFrame(() => shareButton.current?.focus())
  }

  return <section className="commercial-pdf-actions" aria-label={'Documento: ' + label} aria-busy={Boolean(busy)}>
    <div className="commercial-pdf-buttons">
      <button type="button" className="btn btn-secondary" disabled={disabled || !!busy || !!shareModel} onClick={() => generate('download')}>
        {busy === 'download' ? <Loader2 className="pos-v2-spin" size={16}/> : <Download size={16}/>}
        Descargar {label}
      </button>
      <button type="button" className="btn btn-secondary" disabled={disabled || !!busy || !!shareModel} onClick={() => generate('print')}>
        {busy === 'print' ? <Loader2 className="pos-v2-spin" size={16}/> : <Printer size={16}/>}
        Imprimir {label}
      </button>
      <button type="button" className="btn commercial-wa-trigger" disabled={disabled || !!busy || !!shareModel}
        ref={shareButton} onClick={openShare}>{busy === 'share' ? <Loader2 className="pos-v2-spin" size={17}/> : <MessageCircle size={17}/>} Compartir por WhatsApp
      </button>
    </div>
    <small>{kind === 'quote' ? 'PDF A4 · No confirma la venta.' : 'PDF A4 · Importes históricos.'} Imprimí desde el visor PDF. Las observaciones se incluyen.</small>
    {error && <p className="commercial-pdf-error" role="alert">{error}</p>}
    {shareModel && ShareDialog && <ShareDialog model={shareModel} getDocument={getDocument} disabled={disabled} onClose={closeShare}/>}
  </section>
}
