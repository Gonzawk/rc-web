import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Download, FileText, Loader2, MessageCircle, Share2, X } from 'lucide-react'
import { commercialFileName, documentMoney } from '../utils/commercialDocument'
import { commercialShareIdentity, commercialWhatsappUrl, normalizeWhatsappRecipient, whatsappDocumentMessage } from '../utils/commercialWhatsapp'
import { createCommercialFile, downloadCommercialFile } from '../utils/commercialPdfBrowser'

function isMobileDevice() {
  return navigator.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export default function CommercialWhatsappDialog({ model, disabled, getDocument, onClose }) {
  const dialogRef = useRef(null)
  const inputRef = useRef(null)
  const actionLock = useRef(false)
  const mounted = useRef(false)
  const uid = useId()
  const label = model.kind === 'sale' ? 'boleta de compra' : 'presupuesto'
  const [phone, setPhone] = useState(model.phone || '')
  const [message, setMessage] = useState(() => whatsappDocumentMessage(model))
  const [file, setFile] = useState(null)
  const [generationError, setGenerationError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [copied, setCopied] = useState(false)
  const [tried, setTried] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [nativeBusy, setNativeBusy] = useState(false)

  let recipient = null, phoneError = ''
  try { recipient = normalizeWhatsappRecipient(phone) }
  catch (e) { phoneError = e.message }
  const validMessage = message.trim().length > 0 && message.trim().length <= 500
  const mobile = isMobileDevice()
  const chatUrl = recipient && validMessage ? commercialWhatsappUrl(recipient, message, { mobile }) : null

  // La ventana de compartir del sistema debe abrirse por una acción directa.
  // Se prepara el File antes de habilitar el botón, sin transmitirlo ni descargarlo todavía.
  useEffect(() => {
    const dialog = dialogRef.current
    mounted.current = true
    dialog.showModal()
    if (!isMobileDevice() || !model.phone) inputRef.current?.focus()
    return () => {
      mounted.current = false
      if (dialog.open) dialog.close()
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    setFile(null); setGenerationError('')
    createCommercialFile(model, controller.signal)
      .then(value => { if (!controller.signal.aborted) setFile(value) })
      .catch(e => { if (!controller.signal.aborted) setGenerationError(e.message || 'No se pudo preparar el PDF.') })
    return () => controller.abort()
  }, [model, attempt])

  // El navegador puede soportar archivos pero no la combinación de archivo y texto.
  let nativeData = null
  if (file && validMessage && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
    try {
      const data = { files: [file], text: message.trim() }
      if (navigator.canShare(data)) nativeData = data
      else if (navigator.canShare({ files: [file] })) nativeData = { files: [file] }
    } catch { /* Se conserva el flujo web como alternativa. */ }
  }

  const preferNative = mobile && !!nativeData

  function validateAction() {
    setTried(true); setError(''); setStatus('')
    if (disabled || !file) { setError('La operación no está disponible. Cerrá el modal y volvé a intentarlo.'); return false }
    if (!recipient) { inputRef.current?.focus(); return false }
    if (!validMessage) { setError('Ingresá un mensaje para el cliente.'); return false }
    try {
      if (commercialShareIdentity(getDocument()) !== commercialShareIdentity(model))
        throw new Error('La operación cambió. Cerrá el modal y volvé a abrirlo para compartir el PDF actualizado.')
    } catch (e) { setError(e.message || 'El documento dejó de estar disponible.'); return false }
    return true
  }

  function openChat(event) {
    event.preventDefault()
    if (actionLock.current || !validateAction()) return
    actionLock.current = true
    try {
      // Primero se dispara la descarga desde el gesto directo del usuario.
      // El chat solo se abre cuando tenemos el PDF y el número válido.
      if (!downloaded) {
        downloadCommercialFile(file)
        setDownloaded(true)
      }
      const popup = window.open('about:blank', '_blank')
      if (!popup) {
        setError('El PDF se preparó para descargar, pero el navegador bloqueó WhatsApp. Permití ventanas emergentes y presioná Abrir chat nuevamente.')
        return
      }
      try {
        popup.opener = null
        popup.location.replace(chatUrl)
      } catch (e) {
        if (!popup.closed) popup.close()
        throw e
      }
      setStatus('Chat abierto y descarga iniciada. Adjuntá el PDF en WhatsApp, verificá el número y presioná Enviar. No se envió ningún mensaje automáticamente.')
    } catch (e) { setError(e.message || 'No se pudo abrir WhatsApp. Reintentá.') }
    finally { actionLock.current = false }
  }

  async function shareNative() {
    if (actionLock.current || !nativeData || !validateAction()) return
    actionLock.current = true
    setNativeBusy(true)
    try {
      // Sin await previo: conserva la activación del clic para navigator.share().
      await navigator.share(nativeData)
      if (mounted.current) setStatus('Se abrió el flujo de compartir. Verificá el destinatario y el resultado en WhatsApp; el sistema no puede confirmar el envío.')
    } catch (e) {
      if (mounted.current && e.name !== 'AbortError') setError('No se pudo compartir desde el dispositivo. Usá la opción de abrir WhatsApp y adjuntá el PDF.')
    } finally {
      actionLock.current = false
      if (mounted.current) setNativeBusy(false)
    }
  }

  async function copyMessage() {
    setCopied(false)
    try {
      if (!navigator.clipboard?.writeText) throw new Error()
      await navigator.clipboard.writeText(message.trim())
      if (mounted.current) setCopied(true)
    } catch {
      if (mounted.current) setError('No se pudo copiar automáticamente. Seleccioná y copiá el texto del mensaje.')
    }
  }

  function redownload() {
    if (actionLock.current || !validateAction()) return
    try {
      downloadCommercialFile(file); setDownloaded(true)
      setStatus('Solicitud de descarga iniciada. Buscá el archivo en tus descargas.')
    } catch (e) { setError(e.message || 'No se pudo descargar el PDF.') }
  }
  const close = () => { if (!nativeBusy) onClose() }
  return createPortal(
    <dialog ref={dialogRef} className="commercial-share-dialog" aria-labelledby={uid + '-title'}
      aria-describedby={uid + '-description'} onCancel={e => { e.preventDefault(); close() }}>
      <div className="commercial-share-content">
        <header className="commercial-share-heading">
          <span className="commercial-share-icon" aria-hidden="true"><MessageCircle size={23}/></span>
          <div>
            <h2 id={uid + '-title'}>Compartir {label}</h2>
            <p id={uid + '-description'}>Prepará el documento y el mensaje para tu cliente.</p>
          </div>
          <button type="button" className="commercial-share-close" aria-label="Cerrar compartir por WhatsApp" onClick={close} disabled={nativeBusy}><X size={20}/></button>
        </header>
        <form noValidate onSubmit={openChat} className="commercial-share-form">
          <div className="commercial-share-field">
            <label htmlFor={uid + '-phone'}>Número del cliente</label>
            <input ref={inputRef} id={uid + '-phone'} type="tel" inputMode="tel" autoComplete="tel" placeholder="+54 9 383 …"
              maxLength={64} required value={phone} disabled={nativeBusy} aria-invalid={tried && !recipient}
              aria-describedby={uid + '-phone-help'}
              onChange={e => { setPhone(e.target.value); setError(''); setStatus('') }}/>
            <small id={uid + '-phone-help'}>Incluí el código de área. Se aceptan números argentinos y números internacionales con + o 00. Revisá el destinatario antes de enviar.</small>
            {recipient ? <p className="commercial-share-recipient"><CheckCircle2 size={15}/> Destino: <strong>{recipient.formatted}</strong></p>
              : tried && <p className="commercial-share-error" role="alert">{phoneError}</p>}
          </div>
          <div className="commercial-share-field">
            <div className="commercial-share-label-row"><label htmlFor={uid + '-message'}>Mensaje</label>
              <button className="commercial-share-copy" type="button" onClick={copyMessage} disabled={!validMessage || nativeBusy}>{copied ? 'Copiado' : 'Copiar mensaje'}</button></div>
            <textarea id={uid + '-message'} rows={4} maxLength={500} required value={message} disabled={nativeBusy}
              onChange={e => { setMessage(e.target.value); setCopied(false); setError(''); setStatus('') }}/>
          </div>
          <div className="commercial-share-file">
            <span className="commercial-share-file-icon"><FileText size={25}/></span>
            <div><strong>{commercialFileName(model)}</strong>
              <small>PDF A4 · {documentMoney(model.total)} · {model.items.length} {model.items.length === 1 ? 'referencia' : 'referencias'}</small>
            </div>
            <span className="commercial-share-file-state">{file ? <CheckCircle2 size={19} aria-label="PDF listo"/> : !generationError ? <Loader2 size={19} className="pos-v2-spin" aria-label="Preparando PDF"/> : null}</span>
          </div>
          {generationError && <div className="commercial-share-error" role="alert">{generationError} <button type="button" onClick={() => setAttempt(n => n + 1)} className="commercial-share-copy">Reintentar</button></div>}
          <div className="commercial-share-instruction">
            <strong>Cómo enviarlo</strong>
            {preferNative ? <p>Compartí el PDF desde tu dispositivo, elegí WhatsApp y seleccioná el contacto que coincide con el número indicado. Verificá el destinatario antes de enviar.</p>
              : <p>Se descarga el PDF y se abre el chat con el mensaje. Adjuntá el archivo desde Descargas. Si el mensaje no aparece al adjuntar, copialo como comentario.</p>}
            <p>Se utiliza la cuenta de WhatsApp iniciada en tu navegador o dispositivo. El número de destino no cambia los datos de la venta.</p>
          </div>
          {disabled && <p className="commercial-share-error" role="alert">La operación dejó de estar disponible. Cerrá el modal y actualizá el documento.</p>}
          {error && <p className="commercial-share-error" role="alert">{error}</p>}
          {status && <p className="commercial-share-status" role="status">{status}</p>}
          <div className="commercial-share-controls">
            {preferNative && <><button className="btn commercial-share-primary" type="button" onClick={shareNative} disabled={disabled || nativeBusy}>
              {nativeBusy ? <Loader2 className="pos-v2-spin" size={17}/> : <Share2 size={17}/>} Compartir PDF por WhatsApp
            </button><small>Elegí WhatsApp y el contacto en el selector del dispositivo.{!nativeData.text ? ' Copiá el mensaje antes: este dispositivo solo admite el archivo.' : ' La aplicación puede no conservar el texto.'}</small></>}
            <button className={preferNative ? "btn btn-secondary commercial-share-secondary" : "btn commercial-share-primary"} type="submit" disabled={disabled || !file || nativeBusy || !validMessage}>
              <MessageCircle size={18}/> {downloaded ? 'Abrir chat nuevamente' : preferNative ? 'Descargar PDF y abrir chat' : 'Preparar PDF y abrir WhatsApp'}
            </button>
            {nativeData && !preferNative && <><button className="btn btn-secondary commercial-share-secondary" type="button" onClick={shareNative} disabled={disabled || nativeBusy}>
              {nativeBusy ? <Loader2 className="pos-v2-spin" size={17}/> : <Share2 size={17}/>} Compartir archivo desde el dispositivo
            </button><small>Elegí WhatsApp y el destinatario manualmente en el selector del dispositivo.{!nativeData.text ? ' Copiá el mensaje antes, ya que este dispositivo solo admite compartir el archivo.' : ' El texto puede variar según la aplicación elegida.'}</small></>}
            {downloaded && <button className="btn btn-secondary commercial-share-secondary" type="button" onClick={redownload} disabled={disabled || nativeBusy}><Download size={17}/> Descargar PDF nuevamente</button>}
          </div>
        </form>
      </div>
    </dialog>, document.body)
}
