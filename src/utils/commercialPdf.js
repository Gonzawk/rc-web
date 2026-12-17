import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { documentDate, documentMoney } from './commercialDocument.js'

// Helvetica estándar de PDF: español y caracteres imprimibles de WinAnsi.
// Limpiar controles y normalizar símbolos que la fuente no admite.
const printable = value => String(value ?? '').normalize('NFC')
  .replace(/\r\n?/g, '\n').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
  .replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?')
const M = 13, W = 210, H = 297, R = W - M, BOTTOM = H - 20
const BLACK = [25, 25, 25], MUTED = [68, 68, 68], RULE = [175, 175, 175]

export function createCommercialPdf(model, logo) {
  if (!logo || !logo.length) throw new Error('No se pudo cargar el logo de RC Repuestos.')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  doc.setProperties({ title: model.title + ' ' + model.reference, subject: 'Documento no válido como factura', author: model.business.name })
  const font = (size, weight = 'normal', color = BLACK) => {
    doc.setFont('helvetica', weight); doc.setFontSize(size); doc.setTextColor(...color)
  }
  const write = (value, x, y, opts = {}) => doc.text(printable(value), x, y, opts)
  const fit = (value, x, y, maxWidth, opts = {}, minSize = 7) => {
    const original = doc.getFontSize()
    const safe = printable(value).replace(/\n/g, ' ')
    let size = original
    while (doc.getTextWidth(safe) > maxWidth && size > minSize) doc.setFontSize(--size)
    let content = safe
    if (doc.getTextWidth(content) > maxWidth) {
      while (content.length && doc.getTextWidth(content + '...') > maxWidth) content = content.slice(0, -1)
      content += '...'
    }
    write(content, x, y, opts)
    doc.setFontSize(original)
  }
  const rule = y => { doc.setDrawColor(...RULE); doc.setLineWidth(.2); doc.line(M, y, R, y) }
  const wrapped = (value, x, y, width, step = 4.3) => {
    const lines = doc.splitTextToSize(printable(value), width)
    doc.text(lines, x, y, { lineHeightFactor: step / (doc.getFontSize() * 25.4 / 72) })
    return y + lines.length * step
  }
  const logoProps = doc.getImageProperties(logo)
  const logoWidth = Math.min(47, 26 * logoProps.width / logoProps.height)
  const logoHeight = logoWidth * logoProps.height / logoProps.width
  doc.addImage(logo, 'PNG', M, M, logoWidth, logoHeight, 'rc-brand', 'FAST')
  let left = M + logoHeight + 5
  font(11, 'bold'); left = wrapped(model.business.name, M, left, 89, 4.5)
  font(9, 'normal', MUTED)
  const contact = [
    model.business.address,
    model.business.phone && 'Tel.: ' + model.business.phone,
    model.business.whatsapp && model.business.whatsapp !== model.business.phone && 'WhatsApp: ' + model.business.whatsapp,
    model.business.email, model.business.domain
  ].filter(Boolean)
  for (const line of contact) left = wrapped(line, M, left, 89, 4.1)
  font(19, 'bold'); write(model.title, R, M + 7, {align:'right'})
  let right = M + 16
  font(12, 'bold'); right = wrapped(model.reference, 110, right, 87, 5)
  font(9); right = wrapped('Fecha: ' + documentDate(model.createdAt), 110, right + 1, 87)
  right = wrapped('Moneda: pesos argentinos (ARS)', 110, right, 87)
  let y = Math.max(left, right) + 4
  // Mantener un área de cabecera razonable aun con datos de configuración extensos.
  if (y > 115) throw new Error('Los datos comerciales son demasiado extensos para el encabezado A4.')
  doc.setDrawColor(...BLACK); doc.setLineWidth(.35); doc.rect(M, y, R - M, 9)
  font(10, 'bold'); write('DOCUMENTO NO VÁLIDO COMO FACTURA', W / 2, y + 5.9, {align:'center'})
  y += 15
  font(9, 'bold'); write('CLIENTE', M, y); write('OPERACIÓN', 110, y)
  let customerY = y + 5, operationY = y + 5
  font(10); customerY = wrapped(model.customer, M, customerY, 89, 4.5)
  if (model.phone) { font(9); customerY = wrapped('Tel.: ' + model.phone, M, customerY, 89) }
  font(9); operationY = wrapped('Canal: ' + model.channel, 110, operationY, 87)
  operationY = wrapped((model.kind === 'quote' ? 'Pago previsto: ' : 'Medio de pago: ') + model.payment, 110, operationY, 87)
  y = Math.max(customerY, operationY) + 3

  function continuation() {
    font(10, 'bold'); fit(model.business.name, M, 13, 104)
    font(9, 'bold'); write(model.title, R, 13, {align:'right'})
    font(8, 'normal', MUTED); fit(model.reference, M, 18, 105)
    write('Documento no válido como factura', R, 18, {align:'right'})
    rule(21)
  }

  const rows = model.items.map(i => {
    const details = [i.tier]
    if (i.individual > 0) details.push('Desc. ind.' + i.discountHint + ': ' + documentMoney(i.individual))
    if (i.general > 0) details.push('Desc. gral.: ' + documentMoney(i.general))
    return [printable(i.sku), printable(i.name + '\n' + details.join(' | ')),
      String(i.quantity), documentMoney(i.unit), i.discount ? documentMoney(i.discount) : '-', documentMoney(i.net)]
  })
  autoTable(doc, {
    startY: y, margin: { top: 26, left: M, right: M, bottom: 20 }, tableWidth: 184,
    head: [['Código', 'Producto / variante', 'Cant.', 'P. unitario', 'Descuento', 'Subtotal']],
    body: rows, theme: 'plain', showHead: 'everyPage', rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: {top:2.1,bottom:2.1,left:1.5,right:1.5}, textColor: BLACK, overflow: 'linebreak', valign:'middle', lineColor: RULE, lineWidth: 0 },
    headStyles: { fillColor: [239,239,239], textColor: BLACK, fontStyle:'bold', fontSize:8.5, lineWidth: .15 },
    columnStyles: {
      0:{cellWidth:22}, 1:{cellWidth:61}, 2:{cellWidth:12,halign:'right'},
      3:{cellWidth:29,halign:'right'}, 4:{cellWidth:29,halign:'right'}, 5:{cellWidth:31,halign:'right'}
    },
    didParseCell: data => {
      if (data.section === 'head' && data.column.index >= 2) data.cell.styles.halign = 'right'
      if (data.section === 'body' && data.column.index >= 2) {
        const width = [22,61,12,29,29,31][data.column.index] - 3
        font(8.5)
        while (doc.getTextWidth(String(data.cell.raw)) > width && doc.getFontSize() > 5.5)
          doc.setFontSize(doc.getFontSize() - .5)
        data.cell.styles.fontSize = doc.getFontSize()
      }
    },
    didDrawCell: data => {
      if (data.section === 'body') {
        const c = data.cell; doc.setDrawColor(216,216,216); doc.setLineWidth(.12)
        doc.line(c.x, c.y+c.height, c.x+c.width, c.y+c.height)
      }
    },
    willDrawPage: () => { if (doc.getCurrentPageInfo().pageNumber > 1) continuation() }
  })
  y = doc.lastAutoTable.finalY + 7
  function ensure(height) {
    if (y + height > BOTTOM) { doc.addPage(); continuation(); y = 29 }
  }
  const totalHeight = 8 + (model.discounts.length + 1) * 6 + 13
  ensure(totalHeight)
  const units = model.items.reduce((a, i) => a + i.quantity, 0)
  font(9, 'bold'); write(model.items.length + (model.items.length === 1 ? ' referencia / ' : ' referencias / ') + units + (units === 1 ? ' unidad' : ' unidades'), M, y + 4)
  const totalsX = 101
  function totalRow(label, value) {
    font(9); fit(label, totalsX, y, 56); font(9, 'bold'); fit(value, R, y, 39, {align:'right'}); y += 6
  }
  y += 4
  totalRow(model.grossLabel, documentMoney(model.gross))
  for (const d of model.discounts) totalRow(d.label, d.amount ? '- ' + documentMoney(d.amount) : documentMoney(0))
  doc.setDrawColor(...BLACK); doc.setLineWidth(.35); doc.line(totalsX, y-2, R, y-2)
  font(11, 'bold'); write(model.kind === 'quote' ? 'TOTAL ESTIMADO' : 'TOTAL VENTA', totalsX, y + 4)
  font(15, 'bold'); fit(documentMoney(model.total), R, y + 4, 49, {align:'right'})
  y += 13
  // El texto narrativo puede continuar en páginas adicionales, nunca sobre el pie.
  if (model.notes) {
    ensure(12); font(9, 'bold'); write('Observaciones', M, y); y += 5
    font(9); const lines = doc.splitTextToSize(printable(model.notes), R-M)
    for (const line of lines) {
      if (y + 5 > BOTTOM) {
        ensure(5); font(9, 'bold'); write('Observaciones (continuación)', M, y); y += 5
      }
      font(9); write(line, M, y); y += 4.3
    }
    y += 4
  }
  font(8.5, 'normal', MUTED)
  const messageLines = doc.splitTextToSize(printable(model.message), R-M)
  ensure(messageLines.length * 4 + 6)
  font(8.5, 'normal', MUTED); doc.text(messageLines, M, y, {lineHeightFactor:1.25})
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); rule(H - 15)
    font(8, 'normal', MUTED); write('RC Repuestos | Documento no válido como factura', M, H-10)
    write('Página ' + p + ' de ' + pages, R, H-10, {align:'right'})
  }
  return doc
}
