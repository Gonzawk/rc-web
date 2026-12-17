import { parsePhoneNumberFromString } from 'libphonenumber-js/max'

// El destino es independiente del teléfono guardado dentro de la venta.
// Nunca se cambia el cliente ni se presupone un código de área local.
const invalid = 'Ingresá un número válido con código de área. Para otros países, incluí el prefijo internacional (+ o 00).'
export function normalizeWhatsappRecipient(input) {
  const raw = String(input ?? '').trim()
  if (!raw || raw.length > 64 || !/^\+?[0-9\s().-]+$/.test(raw)) throw new Error(invalid)
  let digits = raw.replace(/\D/g, '')
  let international = raw.startsWith('+')
  if (!international && digits.startsWith('00')) {
    international = true
    digits = digits.slice(2)
  }
  // También aceptar números argentinos completos copiados sin el signo +.
  if (!international && (/^549\d{10}$/.test(digits) || /^54\d{10}$/.test(digits))) international = true
  const parsed = parsePhoneNumberFromString((international ? '+' : '') + digits, { defaultCountry: 'AR', extract: false })
  if (!parsed || parsed.ext) throw new Error(invalid)
  let normalized = parsed
  if (parsed.country === 'AR') {
    const national = parsed.nationalNumber
    // WhatsApp Argentina: +54 9 seguido del código de área y número, sin 0 ni 15.
    const candidate = /^9\d{10}$/.test(national) ? '+54' + national :
      /^\d{10}$/.test(national) ? '+549' + national : null
    if (!candidate) throw new Error(invalid)
    normalized = parsePhoneNumberFromString(candidate, { extract: false })
    if (!normalized || normalized.country !== 'AR' || normalized.getType() !== 'MOBILE') throw new Error(invalid)
  }
  if (!normalized.isValid() || !/^\+[1-9]\d{6,14}$/.test(normalized.number)) throw new Error(invalid)
  return { digits: normalized.number.slice(1), international: normalized.number, formatted: normalized.formatInternational() }
}

export function whatsappDocumentMessage(model) {
  if (!model || !['quote', 'sale'].includes(model.kind)) throw new Error('Documento no válido.')
  const name = String(model.business?.name || 'RC Repuestos y Accesorios').replace(/\s+/g, ' ').trim().slice(0, 120)
  return model.kind === 'sale'
    ? `¡Hola! Te compartimos tu boleta de compra de ${name}.\n\n¡Gracias por elegirnos!`
    : `¡Hola! Te compartimos tu presupuesto de ${name}.\n\nQuedamos a disposición por cualquier consulta.`
}

export function commercialWhatsappUrl(recipient, text, { mobile = false } = {}) {
  // Nunca interpolar input sin normalizar en un destino externo.
  const normalized = normalizeWhatsappRecipient('+' + String(recipient?.digits ?? ''))
  const message = String(text ?? '').trim()
  if (!message || message.length > 500) throw new Error('El mensaje debe tener entre 1 y 500 caracteres.')
  const query = new URLSearchParams({ text: message })
  if (mobile) return 'https://wa.me/' + normalized.digits + '?' + query.toString()
  query.set('phone', normalized.digits)
  return 'https://web.whatsapp.com/send?' + query.toString()
}

// Una cotización vuelve a crearse con la hora actual al consultar su modelo.
// Comparar todo el contenido emitido, excepto esa fecha de creación.
export function commercialShareIdentity(model) {
  return JSON.stringify(model.kind === 'quote' ? { ...model, createdAt: null } : model)
}
