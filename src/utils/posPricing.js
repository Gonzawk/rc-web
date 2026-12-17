// Contrato exclusivo de las ventas presenciales (parche backend 01).
// Los importes definitivos se reciben de la API. No se reimplementa el prorrateo.
export const POS_MAX_QUANTITY = 10000
export const POS_MAX_LINES = 500
export const POS_PENDING_KEY = 'rc-repuestos-pos-pending-v1'
export const POS_PAYMENTS = [
  { value: 'Efectivo', label: 'Efectivo', restricted: false },
  { value: 'Transferencia', label: 'Transferencia', restricted: false },
  { value: 'Tarjeta', label: 'Tarjeta', restricted: true },
  { value: 'MercadoPago', label: 'Mercado Pago', restricted: true },
  { value: 'Otro', label: 'Otro', restricted: true }
]

const currency = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2
})
export const posMoney = value => value == null || !Number.isFinite(Number(value)) ? '—' : currency.format(Number(value))
export const tierLabel = type => ({ mayorista: 'Mayorista', oferta: 'Oferta', ninguno: 'Minorista' })[type] || 'Precio histórico'
export const saleChannelLabel = source => ({
  pos: 'Presencial', web_order: 'Pedido web', whatsapp_order: 'Pedido WhatsApp'
})[source] || 'Otro canal'
export const isRestrictedPayment = value => POS_PAYMENTS.some(p => p.value === value && p.restricted)

export function parseDiscount(type, raw, context = 'el descuento') {
  if (type === 'none') return { tipoDescuentoManual: 'none', valorDescuentoManual: 0 }
  if (type !== 'percent' && type !== 'amount') throw new Error(`Tipo inválido en ${context}.`)
  const text = String(raw ?? '').trim().replace(',', '.')
  const precision = type === 'percent' ? 4 : 2
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${precision}})?$`)
  if (!pattern.test(text)) throw new Error(`Ingresá un valor no negativo, con hasta ${precision} decimales, en ${context}.`)
  const value = Number(text)
  // JS no puede representar todos los centavos del numeric(18,2). Limita a un rango exacto y práctico.
  if (!Number.isFinite(value) || value > (type === 'percent' ? 100 : 9999999999999.99))
    throw new Error(`El valor de ${context} está fuera del rango permitido.`)
  return { tipoDescuentoManual: type, valorDescuentoManual: value }
}

export function parseQuantity(raw, label = 'la referencia') {
  if (!/^\d+$/.test(String(raw ?? ''))) throw new Error(`Ingresá una cantidad entera para ${label}.`)
  const quantity = Number(raw)
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > POS_MAX_QUANTITY)
    throw new Error(`La cantidad de ${label} debe estar entre 1 y ${POS_MAX_QUANTITY}.`)
  return quantity
}

export function buildPosQuotePayload(cart, payment, discount) {
  if (!cart.length || cart.length > POS_MAX_LINES) throw new Error('Agregá entre 1 y 500 referencias.')
  if (!POS_PAYMENTS.some(p => p.value === payment)) throw new Error('Seleccioná un medio de pago válido.')
  const ids = new Set()
  const items = cart.map(row => {
    if (!row.variantId || ids.has(row.variantId)) throw new Error('Hay referencias repetidas o inválidas.')
    ids.add(row.variantId)
    const label = row.sku || row.productName || 'la referencia'
    return {
      productoVarianteId: row.variantId,
      cantidad: parseQuantity(row.quantity, label),
      descuento: 0,
      ...parseDiscount(row.discountType, row.discountValue, label)
    }
  })
  return {
    clienteNombre: null, telefono: null, metodoPago: payment, notas: null, descuento: 0,
    ...parseDiscount(discount.type, discount.value, 'el carrito'),
    items
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const hashPattern = /^[0-9a-f]{64}$/i
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0
export function assertPosQuote(quote, payload) {
  const fieldNames = ['subtotal', 'descuentoLineas', 'descuentoCarrito', 'descuento', 'total']
  if (!quote || !hashPattern.test(quote.cotizacionHash ?? '') ||
      typeof quote.requiereEfectivoTransferencia !== 'boolean' ||
      !fieldNames.every(key => amount(quote[key])) || quote.total <= 0 ||
      !Array.isArray(quote.items) || quote.items.length !== payload.items.length)
    throw new Error('La API no devolvió una cotización válida. Verificá que esté instalado el parche 01.')
  const byId = new Map(quote.items.map(row => [row.productoVarianteId, row]))
  const lineAmounts = ['precioLista', 'precioUnitario', 'subtotalBruto', 'stockDisponible',
    'descuentoManual', 'descuentoCarrito', 'descuentoTotal', 'subtotal']
  if (byId.size !== payload.items.length || payload.items.some(item => {
    const line = byId.get(item.productoVarianteId)
    return !line || line.cantidad !== item.cantidad ||
      !['ninguno', 'oferta', 'mayorista'].includes(line.tipoPrecio) || !lineAmounts.every(key => amount(line[key]))
  })) throw new Error('La cotización no coincide con las referencias del carrito.')
  return quote
}

export function newPosId(cryptoApi = globalThis.crypto) {
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()
  if (typeof cryptoApi?.getRandomValues !== 'function') throw new Error('El navegador no permite generar una clave segura de venta.')
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, v => v.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`
}

export function createPosAttempt(payload, quote, customer, id = newPosId()) {
  assertPosQuote(quote, payload)
  if (quote.requiereEfectivoTransferencia && isRestrictedPayment(payload.metodoPago))
    throw new Error('Los productos en oferta o mayoristas solo admiten efectivo o transferencia.')
  if (!uuidPattern.test(id)) throw new Error('Clave de venta inválida.')
  return {
    version: 1,
    payload: {
      ...payload, clienteNombre: customer.name.trim() || 'Venta mostrador',
      telefono: customer.phone.trim() || null, notas: customer.notes.trim() || null,
      solicitudPosId: id, cotizacionHash: quote.cotizacionHash
    },
    quote
  }
}

export function assertPosReceipt(receipt, attempt) {
  if (!receipt || !uuidPattern.test(receipt.id ?? '') || typeof receipt.numero !== 'string' ||
      !receipt.numero || !amount(receipt.total) || receipt.total !== attempt.quote.total)
    throw new Error('La respuesta de confirmación no pudo verificarse. Reintentá la misma operación.')
  return receipt
}

// Solo errores de negocio explícitos garantizan que esta solicitud no se registró.
// Ante sesión vencida, timeout, 5xx, 429, etc., preservar la clave y el cuerpo exactos.
export function isDefinitePosFailure(error) {
  const code = error?.body?.code
  return (error?.status === 400 && code === 'pos_validacion') ||
    (error?.status === 409 && ['pos_producto_no_disponible', 'pos_stock_insuficiente',
      'pos_precio_invalido', 'pos_cotizacion_cambio'].includes(code))
}

export function readPosAttempt(storage) {
  const text = storage.getItem(POS_PENDING_KEY)
  if (!text) return null
  const attempt = JSON.parse(text)
  if (attempt?.version !== 1 || !uuidPattern.test(attempt?.payload?.solicitudPosId ?? '') ||
      !hashPattern.test(attempt?.payload?.cotizacionHash ?? '') ||
      attempt.payload.cotizacionHash !== attempt.quote?.cotizacionHash ||
      !Array.isArray(attempt.payload.items) || !attempt.payload.items.length)
    throw new Error('La operación pendiente no se pudo recuperar. Revisá el historial antes de continuar.')
  assertPosQuote(attempt.quote, attempt.payload)
  return attempt
}

export function restorePosDraft(attempt) {
  if (!attempt) return { cart: [], payment: 'Efectivo', discount: {type: 'none', value: ''}, customer: {name: '', phone: '', notes: ''} }
  const p = attempt.payload
  const rows = new Map(attempt.quote.items.map(row => [row.productoVarianteId, row]))
  return {
    cart: p.items.map(item => {
      const row = rows.get(item.productoVarianteId)
      return {
        variantId: item.productoVarianteId, productName: row.producto, variantName: row.variante,
        sku: row.sku, quantity: String(item.cantidad), stock: row.stockDisponible,
        discountType: item.tipoDescuentoManual, discountValue: String(item.valorDescuentoManual)
      }
    }),
    payment: p.metodoPago,
    discount: {type: p.tipoDescuentoManual, value: String(p.valorDescuentoManual)},
    customer: {name: p.clienteNombre || '', phone: p.telefono || '', notes: p.notas || ''}
  }
}

export function discountDescription(type, value) {
  return type === 'percent' ? `${Number(value).toLocaleString('es-AR', {maximumFractionDigits: 4})}%` :
    type === 'amount' ? posMoney(value) : 'Sin descuento'
}

const nullableNumber = value => value == null ? null : Number(value)
export function mapPosSale(raw) {
  const pay = {1:'Efectivo',2:'Transferencia',3:'Mercado Pago',4:'Tarjeta',5:'Otro'}
  return {
    id: raw.id, number: raw.numero, source: raw.origen, orderId: raw.pedidoId,
    customerName: raw.clienteNombre, phone: raw.telefono, paymentMethod: pay[raw.metodoPago] || 'Otro',
    status: raw.estado, notes: raw.notas, createdAt: raw.creadoEn,
    hasPosBreakdown: raw.tipoDescuentoManualPos != null,
    cartDiscountType: raw.tipoDescuentoManualPos ?? null,
    cartDiscountValue: nullableNumber(raw.valorDescuentoManualPos),
    cartDiscountAmount: nullableNumber(raw.descuentoCarritoPos),
    grossTotal: Number(raw.subtotal), discountAmount: Number(raw.descuento), total: Number(raw.total),
    costTotal: Number(raw.costoTotal), grossProfit: Number(raw.total) - Number(raw.costoTotal),
    items: (raw.items || []).map(row => ({
      variantId: row.productoVarianteId, sku: row.sku, name: row.producto, variant: row.variante || '',
      quantity: Number(row.cantidad), listUnitPrice: nullableNumber(row.precioLista),
      unitPrice: Number(row.precioUnitario), unitCost: Number(row.costoUnitario),
      discountAllocated: Number(row.descuento), discountType: row.tipoDescuento ?? null, subtotal: Number(row.subtotal),
      manualDiscountType: row.tipoDescuentoManualPos ?? null,
      manualDiscountValue: nullableNumber(row.valorDescuentoManualPos),
      manualDiscountAmount: nullableNumber(row.descuentoManualPos),
      cartDiscountAmount: nullableNumber(row.descuentoCarritoPos)
    }))
  }
}
