import { ArrowLeft, CircleDollarSign, PackageCheck, ReceiptText, RefreshCw } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { operationsRepository as ops } from '../../repositories/operationsRepository'
import { dateTime } from '../../utils/commerce'
import { discountDescription, posMoney, saleChannelLabel, tierLabel } from '../../utils/posPricing'
import '../../styles/posAdmin.css'
import { useAppData } from '../../context/AppDataContext'
import CommercialPdfActions from '../../components/CommercialPdfActions'
import { buildSaleDocument } from '../../utils/commercialDocument'

function SalePrice({ item }) {
  const type = item.discountType
  if (type === 'efectivo_transferencia') return <span className="pos-tier pos-tier--ninguno">Efectivo / transferencia</span>
  return <span className={`pos-tier pos-tier--${type || 'ninguno'}`}>{tierLabel(type)}</span>
}

function SaleLine({ item, modern, source }) {
  const gross = item.quantity * item.unitPrice
  return <article className="pos-sale-line">
    <div className="pos-sale-line-title"><strong>{item.name}</strong>
      <span>{[item.variant, item.sku].filter(Boolean).join(' · ')}</span></div>
    <div className="pos-sale-line-total">
      <span>{item.quantity} × {posMoney(item.unitPrice)}</span>
      <strong>{posMoney(item.subtotal)}</strong>
    </div>
    <div className="pos-sale-pricing"><SalePrice item={item}/>
      <span>Precio de lista: <strong>{posMoney(item.listUnitPrice)}</strong></span>
      <span>Precio aplicado: <strong>{posMoney(item.unitPrice)}</strong></span>
    </div>
    {modern ? <div className="pos-sale-breakdown">
      <span>Subtotal comercial <b>{posMoney(gross)}</b></span>
      <span className="pos-sale-disc">Descuento individual{item.manualDiscountType && item.manualDiscountType !== 'none' ? ` (${discountDescription(item.manualDiscountType, item.manualDiscountValue)})` : ''}
        <b>− {posMoney(item.manualDiscountAmount)}</b></span>
      <span className="pos-sale-disc">Descuento del carrito asignado <b>− {posMoney(item.cartDiscountAmount)}</b></span>
      <span>Neto de la referencia <b>{posMoney(item.subtotal)}</b></span>
    </div> : <div className="pos-sale-historic">
      {source === 'web_order' || source === 'whatsapp_order' ?
        <>Descuento por medio de pago: {posMoney(item.discountAllocated)}.</> :
        <>Descuento registrado en la línea: {posMoney(item.discountAllocated)}. El desglose POS nuevo no está disponible para esta venta histórica.</>}
    </div>}
    <div className="pos-sale-margin">Costo: <b>{posMoney(item.unitCost)}</b> c/u · Margen bruto de línea{!modern && source === 'pos' ? ' (antes de descuento general histórico)' : ''}: <b>{posMoney(item.subtotal - item.quantity * item.unitCost)}</b></div>
  </article>
}

export default function AdminSaleDetailPage() {
  const { id } = useParams()
  const { data } = useAppData()
  const location = useLocation()
  const [sale, setSale] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const created = Boolean(location.state?.created)

  useEffect(() => {
    let live = true
    setSale(null); setLoading(true); setError('')
    ops.saleById(id).then(raw => { if (live) setSale(ops.mapSale(raw)) })
      .catch(e => { if (live) setError(e.message || 'No se pudo cargar la venta.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [id, revision])

  const createdNotice = created && <div className="notice-success" role="status">{location.state?.repeated
    ? 'Venta recuperada correctamente. No se registraron movimientos duplicados.'
    : 'Venta confirmada correctamente. El stock y los movimientos de caja ya fueron actualizados.'}
    {location.state?.number && ` Número: ${location.state.number}.`}</div>

  if (loading) return <>{createdNotice}<div className="screen-loader">Cargando detalle de venta…</div></>
  if (!sale) return <>{createdNotice}<div className="admin-panel empty-agenda"><h2>No se pudo cargar el detalle</h2><p>{error}</p>
    {created && <p>La confirmación ya fue recibida. No vuelvas a registrar esta operación.</p>}
    <button className="btn btn-primary" type="button" onClick={() => setRevision(n => n + 1)}><RefreshCw size={15}/> Reintentar detalle</button>
    <Link className="btn btn-secondary" to="/admin/ventas/historial">Volver al historial</Link></div></>

  const marginPct = sale.total ? sale.grossProfit / sale.total * 100 : 0
  const modern = sale.hasPosBreakdown
  const lineDiscounts = modern ? sale.items.reduce((sum, item) => sum + (item.manualDiscountAmount ?? 0), 0) : null
  const statusText = ({1:'Confirmada',2:'Anulada',3:'Reintegrada'})[sale.status] || 'Registrada'
  return <div className="pos-sale-detail">
    <div className="admin-page-header compact-page-header"><div>
      <Link className="back-link" to="/admin/ventas/historial"><ArrowLeft size={15}/> Volver al historial</Link>
      <span className="section-kicker">Detalle de venta</span><h1>{sale.number}</h1>
      <p>Registro completo de la operación y sus importes históricos.</p>
    </div><span className={`status-pill ${sale.status === 1 ? 'success' : 'neutral'}`}>{statusText}</span></div>
    {createdNotice}
    {sale.status === 1 && <CommercialPdfActions kind="sale"
      getDocument={() => buildSaleDocument({ sale, settings: data?.settings })}/>}
    <div className="sale-detail-stats">
      <article><ReceiptText/><span>Total vendido</span><strong>{posMoney(sale.total)}</strong>{sale.discountAmount > 0 && <small>Descuentos: {posMoney(sale.discountAmount)}</small>}</article>
      <article><PackageCheck/><span>Costo vendido</span><strong>{posMoney(sale.costTotal)}</strong></article>
      <article><CircleDollarSign/><span>Margen bruto</span><strong>{posMoney(sale.grossProfit)}</strong><small>{marginPct.toFixed(1)}% sobre venta</small></article>
    </div>
    <div className="detail-two-columns">
      <section className="admin-panel">
        <h2>Productos</h2>
        <div className="sale-items-detail">
          {sale.items.map((item,index) => <SaleLine key={`${item.variantId}-${index}`} item={item} modern={modern} source={sale.source}/>)}
        </div>
        <div className="pos-sale-totals">
          <div><span>Subtotal registrado</span><b>{posMoney(sale.grossTotal)}</b></div>
          {modern ? <>
            <div className="pos-sale-disc"><span>Descuentos individuales</span><b>− {posMoney(lineDiscounts)}</b></div>
            <div className="pos-sale-disc"><span>Descuento general{sale.cartDiscountType !== 'none' ? ` (${discountDescription(sale.cartDiscountType, sale.cartDiscountValue)})` : ''}</span>
              <b>− {posMoney(sale.cartDiscountAmount)}</b></div>
          </> : <div className="pos-sale-disc"><span>Descuento registrado en la venta</span><b>− {posMoney(sale.discountAmount)}</b></div>}
          <div className="pos-sale-grand"><span>Total de la operación</span><b>{posMoney(sale.total)}</b></div>
        </div>
      </section>
      <aside className="admin-panel sale-meta">
        <h2>Datos de la operación</h2>
        <dl>
          <div><dt>Fecha</dt><dd>{dateTime(sale.createdAt)}</dd></div>
          <div><dt>Cliente</dt><dd>{sale.customerName || 'Consumidor final'}</dd></div>
          {sale.phone && <div><dt>Celular</dt><dd>{sale.phone}</dd></div>}
          <div><dt>Origen</dt><dd>{saleChannelLabel(sale.source)}</dd></div>
          <div><dt>Medio de pago</dt><dd>{sale.paymentMethod}</dd></div>
          {sale.orderId && <div><dt>Pedido vinculado</dt><dd>#{sale.orderId}</dd></div>}
          {sale.notes && <div><dt>Notas</dt><dd>{sale.notes}</dd></div>}
        </dl>
        {!modern && sale.source === 'pos' && <small className="pos-sale-historic">Venta anterior al nuevo desglose comercial del POS. Los importes originales se conservan sin recalcular.</small>}
      </aside>
    </div>
    <Link className="btn btn-secondary pos-v2-more" to="/admin/pos">Nueva venta presencial</Link>
  </div>
}
