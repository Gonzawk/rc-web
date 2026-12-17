// Modelos de documentos comerciales. Solo se leen importes aprobados por la API.
import { POS_PAYMENTS, saleChannelLabel, tierLabel } from './posPricing.js'

const money = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 })
const text = value => String(value ?? '').trim()
export const documentMoney = value => '$ ' + money.format(value)
const amount = (value, label) => {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0 || !Number.isSafeInteger(Math.round(Number(value) * 100)))
    throw new Error('Importe inválido en ' + label + '. Revisá el detalle de la operación.')
  return Number(value)
}
const qty = value => {
  if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0) throw new Error('Cantidad inválida en el documento.')
  return Number(value)
}
const date = value => {
  if (!value || !Number.isFinite(new Date(value).getTime())) throw new Error('Fecha de operación inválida.')
  return new Date(value).toISOString()
}
export const documentDate = value => new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Catamarca', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
}).format(new Date(value))
const discountLabel = (type, value) => type === 'percent' && value != null ? ' (' + percent.format(value) + '%)' : ''
const priceLabel = type => type === 'efectivo_transferencia' ? 'Efectivo / transferencia' : tierLabel(type)
function business(settings = {}) {
  settings = settings || {}
  return {
    name: text(settings.displayName) || 'RC Repuestos y Accesorios',
    address: text(settings.address), phone: text(settings.phone), whatsapp: text(settings.whatsapp),
    email: text(settings.email), domain: text(settings.domain)
  }
}
const itemName = (name, variant) => [text(name) || 'Producto', text(variant)].filter(Boolean).join(' / ')
function check(model) {
  if (!model.items.length) throw new Error('No hay productos para imprimir.')
  if (Math.abs(model.gross - model.discounts.reduce((a, d) => a + d.amount, 0) - model.total) > .011)
    throw new Error('Los totales registrados no coinciden. Revisá la operación antes de imprimir.')
  return model
}
export function buildQuoteDocument({ quote, customer = {}, payment, settings, now = new Date() }) {
  if (!quote || !/^[a-f0-9]{64}$/i.test(quote.cotizacionHash || '') || !Array.isArray(quote.items))
    throw new Error('Esperá una cotización válida del carrito.')
  const method = POS_PAYMENTS.find(p => p.value === payment)
  if (!method || (quote.requiereEfectivoTransferencia && method.restricted))
    throw new Error('Seleccioná un medio de pago compatible con la cotización.')
  return check({
    kind: 'quote', title: 'PRESUPUESTO', reference: 'Ref. ' + quote.cotizacionHash.slice(0, 12).toUpperCase(),
    createdAt: date(now), business: business(settings), customer: text(customer.name) || 'Venta mostrador',
    phone: text(customer.phone), payment: method.label, channel: 'Presencial',
    items: quote.items.map(i => ({
      sku: text(i.sku) || '-', name: itemName(i.producto, i.variante), tier: priceLabel(i.tipoPrecio),
      quantity: qty(i.cantidad), unit: amount(i.precioUnitario, 'precio'), discount: amount(i.descuentoTotal, 'descuento'),
      net: amount(i.subtotal, 'subtotal'), individual: amount(i.descuentoManual, 'descuento individual'),
      general: amount(i.descuentoCarrito, 'descuento general'), discountHint: discountLabel(i.tipoDescuentoManual, i.valorDescuentoManual)
    })),
    gross: amount(quote.subtotal, 'subtotal comercial'), grossLabel: 'Subtotal comercial',
    discounts: [
      {label: 'Descuentos individuales', amount: amount(quote.descuentoLineas, 'descuentos individuales')},
      {label: 'Descuento general' + discountLabel(quote.tipoDescuentoManual, quote.valorDescuentoManual), amount: amount(quote.descuentoCarrito, 'descuento general')}
    ],
    total: amount(quote.total, 'total'),
    notes: text(customer.notes), message: 'No registra una venta ni reserva stock. Precios y disponibilidad sujetos a confirmación.'
  })
}
export function buildSaleDocument({ sale, settings }) {
  if (!sale || Number(sale.status) !== 1 || !text(sale.number) || !Array.isArray(sale.items))
    throw new Error('Solo se puede emitir una boleta de una venta confirmada.')
  const modern = sale.hasPosBreakdown
  const legacy = !modern && sale.source === 'pos'
  const items = sale.items.map(i => ({
    sku: text(i.sku) || '-', name: itemName(i.name, i.variant), tier: priceLabel(i.discountType),
    quantity: qty(i.quantity), unit: amount(i.unitPrice, 'precio'), discount: amount(i.discountAllocated, 'descuento'),
    net: amount(i.subtotal, 'subtotal'), individual: modern ? amount(i.manualDiscountAmount, 'descuento individual') : null,
    general: modern ? amount(i.cartDiscountAmount, 'descuento general') : null,
    discountHint: modern ? discountLabel(i.manualDiscountType, i.manualDiscountValue) : ''
  }))
  return check({
    kind: 'sale', title: 'BOLETA DE VENTA', reference: text(sale.number),
    createdAt: date(sale.createdAt), business: business(settings), customer: text(sale.customerName) || 'Consumidor final',
    phone: text(sale.phone), payment: text(sale.paymentMethod) || 'No registrado', channel: saleChannelLabel(sale.source),
    items, gross: amount(sale.grossTotal, 'subtotal registrado'),
    grossLabel: legacy ? 'Subtotal tras descuentos de línea' : 'Subtotal comercial',
    discounts: modern ? [
      {label: 'Descuentos individuales', amount: items.reduce((a, i) => a + Math.round(i.individual * 100), 0) / 100},
      {label: 'Descuento general' + discountLabel(sale.cartDiscountType, sale.cartDiscountValue), amount: amount(sale.cartDiscountAmount, 'descuento general')}
    ] : [{label: legacy ? 'Descuento general registrado' : 'Descuento registrado', amount: amount(sale.discountAmount, 'descuento registrado')}],
    total: amount(sale.total, 'total'), notes: text(sale.notes),
    message: legacy ? 'Importes históricos. El descuento general no está distribuido entre las líneas.' : 'Importes de la venta registrada.'
  })
}
export function commercialFileName(model) {
  const safe = model.reference.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return 'RC-' + (model.kind === 'sale' ? 'Boleta' : 'Presupuesto') + '-' + (safe || 'Documento') + '.pdf'
}
