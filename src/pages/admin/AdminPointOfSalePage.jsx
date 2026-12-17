import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ClipboardList, Grid2X2, List, Loader2, Minus, Package, Plus, RefreshCw, Search, ShoppingCart, Trash2, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAppData } from '../../context/AppDataContext'
import { apiCatalogRepository } from '../../repositories/apiCatalogRepository'
import { operationsRepository as ops } from '../../repositories/operationsRepository'
import { priceForQuantity } from '../../utils/wholesalePricing'
import {
  POS_MAX_LINES, POS_MAX_QUANTITY, POS_PAYMENTS, POS_PENDING_KEY, assertPosQuote, assertPosReceipt,
  buildPosQuotePayload, createPosAttempt, isDefinitePosFailure, isRestrictedPayment,
  posMoney, readPosAttempt, restorePosDraft, tierLabel
} from '../../utils/posPricing'
import '../../styles/posAdmin.css'
import '../../styles/posMobile.css'
import { filterMobileReferences, mobileCatalogOptions } from '../../utils/posMobile'
import CommercialPdfActions from '../../components/CommercialPdfActions'
import { buildQuoteDocument } from '../../utils/commercialDocument'

const PAGE_SIZE = 40
const MOBILE_PAGE_SIZE = 24
const COMPACT_QUERY = '(max-width: 940px)'
function useCompactPos() {
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT_QUERY).matches)
  useEffect(() => {
    const media = window.matchMedia(COMPACT_QUERY)
    const sync = () => setCompact(media.matches)
    sync()
    if (media.addEventListener) media.addEventListener('change', sync)
    else media.addListener(sync)
    return () => {
      if (media.removeEventListener) media.removeEventListener('change', sync)
      else media.removeListener(sync)
    }
  }, [])
  return compact
}
const variantName = v => [v.color, v.size, v.name].filter(Boolean).join(' · ') || 'Referencia única'
const maxStock = stock => Math.max(0, Math.min(POS_MAX_QUANTITY, Math.floor(Number(stock) || 0)))

function loadInitial() {
  try {
    const attempt = readPosAttempt(window.sessionStorage)
    return { attempt, error: '', ...restorePosDraft(attempt) }
  } catch (error) {
    return { attempt: null, error: error.message || 'No se pudo recuperar la sesión del POS.', ...restorePosDraft(null) }
  }
}

function toReferences(products) {
  return products.filter(p => p.active !== false).flatMap(product =>
    (product.variants || []).filter(v => v.active !== false && v.available !== false && maxStock(v.availableStock) > 0)
      .map(variant => {
        const list = Number(variant.listPrice)
        const min = Number(variant.wholesaleMinQuantity)
        const wholesalePrice = Number(variant.wholesalePrice)
        const wholesale = Boolean(variant.wholesaleEnabled && wholesalePrice > 0 && wholesalePrice < list &&
          Number.isInteger(min) && min >= 2 && min <= POS_MAX_QUANTITY)
        const normal = priceForQuantity(product, variant, 1)
        return {
          product, variant, variantId: variant.id, productName: product.name, variantName: variantName(variant),
          sku: variant.sku, barcode: variant.barcode, brand: product.brand, image: variant.image || product.image,
          stock: maxStock(variant.availableStock), list, normalPrice: normal.price,
          hasOffer: normal.offer, wholesale, wholesalePrice, min
        }
      })
  ).filter(row => row.variantId && Number.isFinite(row.list) && row.list > 0)
}

function DiscountFields({ type, value, onType, onValue, label, disabled }) {
  return <div className="pos-discount-fields">
    <label><span>{label}</span>
      <select aria-label={label} value={type} disabled={disabled} onChange={e => onType(e.target.value)}>
        <option value="none">Sin descuento</option>
        <option value="percent">Porcentaje (%)</option>
        <option value="amount">Monto fijo ($)</option>
      </select>
    </label>
    {type !== 'none' && <label><span>{type === 'percent' ? 'Porcentaje' : 'Monto sobre el subtotal'}</span>
      <div className="pos-discount-input">
        <input aria-label={label + ' - valor'} inputMode="decimal" type="text" value={value} disabled={disabled}
          onChange={e => onValue(e.target.value)} placeholder="0" autoComplete="off" maxLength={20}/>
        <span aria-hidden="true">{type === 'percent' ? '%' : '$'}</span>
      </div>
    </label>}
  </div>
}

function Tier({ type }) {
  return <span className={`pos-tier pos-tier--${type || 'ninguno'}`}>{tierLabel(type)}</span>
}

function ReferenceCard({ reference: r, quantity, onAdd, disabled }) {
  const full = Number(quantity) >= r.stock
  const selected = Number(quantity) > 0
  return <button type="button" className="pos-v2-product" data-in-cart={selected ? "true" : undefined} disabled={disabled || full}
    onClick={() => onAdd(r)} aria-label={`Agregar ${r.productName}, ${r.sku}`}>
    <div className="pos-v2-photo"><Package size={23}/>{r.image &&
      <img src={r.image} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none' }}/>}</div>
    <div className="pos-v2-product-copy">
      <span className="pos-v2-sku">{r.sku} {r.brand && `· ${r.brand}`}</span>
      <strong>{r.productName}</strong>
      <small>{r.variantName}</small>
      <span className="pos-v2-price">{posMoney(r.normalPrice)} <small>c/u {r.hasOffer ? '· Oferta' : ''}</small></span>
      {r.wholesale && <span className="pos-v2-wholesale">{posMoney(r.wholesalePrice)} c/u desde {r.min} u.</span>}
      <span className="pos-v2-stock">{full ? 'Máximo disponible agregado' : `${r.stock} disponibles`}</span>
    </div>
    <span className="pos-v2-add" aria-hidden="true"><Plus size={19}/><span className="pos-mobile-add-text">{full ? 'Stock completo' : selected ? 'Agregar otra' : 'Agregar'}</span></span>
    {selected && <span className="pos-mobile-selected"><ShoppingCart size={13}/> {quantity} en carrito</span>}
  </button>
}

function CartLine({ row, reference, quoted, onChange, onRemove, disabled }) {
  const q = Number(row.quantity)
  const stock = quoted ? maxStock(quoted.stockDisponible) : reference ? reference.stock : (row.stock ?? POS_MAX_QUANTITY)
  const estimate = reference && Number.isInteger(q) && q > 0 ? priceForQuantity(reference.product, reference.variant, q) : null
  const estimatedTier = estimate ? estimate.wholesaleWins ? 'mayorista' : estimate.offer ? 'oferta' : 'ninguno' : null
  const type = quoted?.tipoPrecio || estimatedTier
  const unit = quoted?.precioUnitario ?? estimate?.price
  const min = quoted?.cantidadMinimaMayorista ?? (reference?.wholesale ? reference.min : null)
  const showMin = min && Number.isInteger(q) && q > 0 && q < min
  const label = row.sku || row.productName
  const validCount = Number.isInteger(q) && q >= 1 && q <= POS_MAX_QUANTITY
  const stockWarning = (reference || quoted) && q > stock
  return <article className="pos-v2-line">
    <div className="pos-v2-line-head">
      <div><strong>{quoted?.producto || reference?.productName || row.productName}</strong>
        <small>{quoted?.variante || reference?.variantName || row.variantName} · {label}</small></div>
      <button type="button" className="pos-v2-icon pos-v2-remove" disabled={disabled}
        onClick={onRemove} aria-label={`Quitar ${label}`}><Trash2 size={17}/></button>
    </div>
    <div className="pos-v2-line-prices">
      <div className="pos-v2-tier-group">{type && <Tier type={type}/>}
        {unit != null && <span>{posMoney(unit)} <small>c/u{quoted ? '' : ' estimado'}</small></span>}</div>
      <strong>{quoted ? posMoney(quoted.subtotal) : '—'}</strong>
    </div>
    {showMin && <small className="pos-v2-threshold">Faltan {min - q} unidades para habilitar el precio mayorista.</small>}
    {type === 'mayorista' && <small className="pos-v2-wholesale">Precio mayorista en todas las unidades.</small>}
    {type === 'oferta' && min && q >= min && <small className="pos-v2-threshold">Se aplica la oferta igual o más conveniente que el precio mayorista.</small>}
    <div className="pos-v2-qty-row">
      <span>Cantidad</span>
      <div className="pos-v2-qty">
        <button type="button" className="pos-v2-icon" aria-label={`Disminuir cantidad de ${label}`}
          disabled={disabled || !validCount || q <= 1} onClick={() => onChange({quantity: String(q - 1)})}><Minus size={16}/></button>
        <input type="text" inputMode="numeric" maxLength={5} value={row.quantity}
          aria-label={`Cantidad de ${label}`} disabled={disabled}
          onChange={e => { if (/^\d*$/.test(e.target.value)) onChange({quantity: e.target.value}) }}/>
        <button type="button" className="pos-v2-icon" aria-label={`Aumentar cantidad de ${label}`}
          disabled={disabled || !validCount || q >= stock || q >= POS_MAX_QUANTITY}
          onClick={() => onChange({quantity: String(q + 1)})}><Plus size={16}/></button>
      </div>
      <small>{stock} disponibles</small>
    </div>
    {stockWarning && <small className="pos-v2-error-text">La cantidad supera el stock informado. Actualizá las referencias o corregí la cantidad.</small>}
    <DiscountFields type={row.discountType} value={row.discountValue} label={`Descuento de ${label}`}
      disabled={disabled} onType={discountType => onChange({discountType, discountValue: discountType === 'none' ? '' : '0'})}
      onValue={discountValue => onChange({discountValue})}/>
    {quoted && (quoted.descuentoManual > 0 || quoted.descuentoCarrito > 0) && <div className="pos-v2-line-breakdown">
      <span>Subtotal antes de descuentos <b>{posMoney(quoted.subtotalBruto)}</b></span>
      {quoted.descuentoManual > 0 && <span>Descuento de línea <b>− {posMoney(quoted.descuentoManual)}</b></span>}
      {quoted.descuentoCarrito > 0 && <span>Descuento general asignado <b>− {posMoney(quoted.descuentoCarrito)}</b></span>}
      <span className="pos-v2-net">Neto de la referencia <b>{posMoney(quoted.subtotal)}</b></span>
    </div>}
  </article>
}

export default function AdminPointOfSalePage() {
  const { confirmSale, data } = useAppData()
  const navigate = useNavigate()
  const [initial] = useState(loadInitial)
  const [cart, setCart] = useState(initial.cart)
  const [customer, setCustomer] = useState(initial.customer)
  const [payment, setPayment] = useState(initial.payment)
  const [discount, setDiscount] = useState(initial.discount)
  const [pending, setPending] = useState(initial.attempt)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [products, setProducts] = useState([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [query, setQuery] = useState('')
  const compact = useCompactPos()
  const pageSize = compact ? MOBILE_PAGE_SIZE : PAGE_SIZE
  const [limit, setLimit] = useState(() => pageSize)
  const [mobileView, setMobileView] = useState(() => initial.attempt ? 'review' : 'catalog')
  const [cardView, setCardView] = useState('grid')
  const [category, setCategory] = useState('')
  const [brand, setBrand] = useState('')
  const mobileNav = useRef(null)
  const mobileNavAnchor = useRef(null)
  const savedCatalogScroll = useRef(null)
  const errorRef = useRef(null)
  const searchRef = useRef(null)
  useEffect(() => { setLimit(n => Math.max(n, pageSize)) }, [pageSize])
  useEffect(() => {
    if (compact && message) errorRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
  }, [compact, message])

  function showMobileView(next) {
    if (next === mobileView) return
    if (mobileView === 'catalog') savedCatalogScroll.current = window.scrollY
    setMobileView(next)
    // No se remonta ningún panel ni se descarta el carrito/cotización.
    window.requestAnimationFrame(() => {
      if (!window.matchMedia(COMPACT_QUERY).matches) return
      const nav = mobileNav.current
      if (!nav) return
      const anchor = mobileNavAnchor.current
      const navTop = anchor ? Math.max(0, anchor.getBoundingClientRect().top + window.scrollY - 64) : 0
      if (next === 'catalog' && savedCatalogScroll.current != null) {
        window.scrollTo({ top: savedCatalogScroll.current, behavior: 'instant' })
      } else {
        window.scrollTo({ top: navTop, behavior: 'instant' })
      }
      nav.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
    })
  }
  function setSearch(value) { setQuery(value); setLimit(pageSize) }
  function resetMobileFilters() { setCategory(''); setBrand(''); setLimit(pageSize); setQuery('') }
  const [revision, setRevision] = useState(0)
  const [quoteResult, setQuoteResult] = useState(null)
  const busy = useRef(false)
  const live = useRef(false)
  const catalogRequest = useRef(0)
  const storageError = initial.error

  useEffect(() => {
    live.current = true
    return () => { live.current = false; catalogRequest.current++ }
  }, [])

  const refreshProducts = useCallback(async () => {
    const current = ++catalogRequest.current
    setCatalogLoading(true)
    setCatalogError('')
    try {
      const values = await apiCatalogRepository.adminProducts()
      if (live.current && catalogRequest.current === current) setProducts(values)
    } catch (error) {
      if (live.current && catalogRequest.current === current) setCatalogError(error.message || 'No se pudo cargar el catálogo administrativo.')
    } finally {
      if (live.current && catalogRequest.current === current) setCatalogLoading(false)
    }
  }, [])
  useEffect(() => { void refreshProducts() }, [refreshProducts])

  // Si la petición se interrumpe, la misma solicitud puede recuperarse en esta pestaña.
  useEffect(() => {
    if (!pending) return
    const guard = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [pending])

  const references = useMemo(() => toReferences(products), [products])
  const referencesById = useMemo(() => new Map(references.map(r => [r.variantId, r])), [references])
  const cartById = useMemo(() => new Map(cart.map(r => [r.variantId, r])), [cart])
  const categories = useMemo(() => mobileCatalogOptions(references, 'category'), [references])
  const brands = useMemo(() => mobileCatalogOptions(references, 'brand'), [references])
  const matches = useMemo(() => {
    if (compact) return filterMobileReferences(references, {query, category, brand})
    const q = query.trim().toLowerCase()
    return !q ? references : references.filter(r =>
      `${r.productName} ${r.variantName} ${r.sku} ${r.barcode || ''} ${r.brand || ''}`.toLowerCase().includes(q))
  }, [references, query, compact, category, brand])

  const request = useMemo(() => {
    if (!cart.length) return { payload: null, error: '' }
    try { return { payload: buildPosQuotePayload(cart, payment, discount), error: '' } }
    catch (error) { return { payload: null, error: error.message } }
  }, [cart, payment, discount])
  const payloadKey = request.payload ? JSON.stringify(request.payload) : null
  const requestKey = payloadKey ? `${revision}:${payloadKey}` : null

  useEffect(() => {
    if (!requestKey || pending || storageError) return
    const controller = new AbortController()
    let active = true
    const payload = JSON.parse(payloadKey)
    const timer = setTimeout(async () => {
      try {
        const data = assertPosQuote(await ops.quoteSale(payload, controller.signal), payload)
        if (active) setQuoteResult({ key: requestKey, data, error: '' })
      } catch (error) {
        if (active && !controller.signal.aborted) setQuoteResult({ key: requestKey, data: null,
          error: error.message || 'No se pudo cotizar la venta.' })
      }
    }, 300)
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [requestKey, payloadKey, pending, storageError])

  const currentQuote = pending?.quote || (quoteResult?.key === requestKey ? quoteResult.data : null)
  const quoteError = !pending && quoteResult?.key === requestKey ? quoteResult.error : ''
  const quoting = Boolean(requestKey && !pending && !currentQuote && !quoteError && !storageError)
  const quotedById = useMemo(() => new Map((currentQuote?.items || []).map(r => [r.productoVarianteId, r])), [currentQuote])
  const locallyRestricted = cart.some(row => {
    const ref = referencesById.get(row.variantId)
    return Boolean(ref && priceForQuantity(ref.product, ref.variant, Number(row.quantity)).promotional)
  })
  const restricted = currentQuote ? currentQuote.requiereEfectivoTransferencia : locallyRestricted
  const paymentInvalid = restricted && isRestrictedPayment(payment)
  const locked = submitting || Boolean(pending) || Boolean(storageError)
  const totalUnits = cart.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)

  function patchRow(id, patch) {
    if (busy.current || locked) return
    setMessage('')
    setCart(rows => rows.map(row => row.variantId === id ? { ...row, ...patch } : row))
  }
  function add(r) {
    if (busy.current || locked) return
    setMessage('')
    setCart(rows => {
      const existing = rows.find(row => row.variantId === r.variantId)
      if (existing) return rows.map(row => row.variantId === r.variantId
        ? {...row, quantity: String(Math.min(r.stock, Math.max(0, Number(row.quantity) || 0) + 1))}
        : row)
      if (rows.length >= POS_MAX_LINES) return rows
      return [...rows, { variantId: r.variantId, productName: r.productName, variantName: r.variantName,
        sku: r.sku, stock: r.stock, quantity: '1', discountType: 'none', discountValue: '' }]
    })
  }
  function remove(id) {
    if (busy.current || locked) return
    setMessage('')
    setCart(rows => rows.filter(row => row.variantId !== id))
  }
  function retryQuote() {
    setMessage('')
    setRevision(n => n + 1)
    void refreshProducts()
  }
  function changePayment(event) {
    setMessage('')
    setPayment(event.target.value)
  }
  function clearStoredAttempt(attempt) {
    // No borrar una solicitud diferente ante un almacenamiento inesperado.
    const stored = readPosAttempt(window.sessionStorage)
    if (stored?.payload.solicitudPosId === attempt.payload.solicitudPosId)
      window.sessionStorage.removeItem(POS_PENDING_KEY)
  }
  async function submit(attempt = null) {
    if (busy.current || storageError) return
    if (!attempt && (!currentQuote || !request.payload || quoting || quoteError || paymentInvalid || pending)) return
    busy.current = true
    setSubmitting(true)
    setMessage('')
    let activeAttempt = attempt
    let sent = false
    try {
      if (!activeAttempt) {
        // Si existe otra operación almacenada, nunca sobrescribir su clave.
        const existing = readPosAttempt(window.sessionStorage)
        if (existing) {
          const draft = restorePosDraft(existing)
          setCart(draft.cart); setCustomer(draft.customer); setPayment(draft.payment); setDiscount(draft.discount)
          setPending(existing)
          setMessage('Ya existe una venta pendiente en esta pestaña. Reintentá esa operación antes de iniciar otra.')
          return
        }
        activeAttempt = createPosAttempt(request.payload, currentQuote, customer)
        window.sessionStorage.setItem(POS_PENDING_KEY, JSON.stringify(activeAttempt))
      }
      setPending(activeAttempt)
      sent = true
      const receipt = assertPosReceipt(await confirmSale(activeAttempt.payload), activeAttempt)
      // Si abandonó la página, conservar la solicitud para recuperar el resultado al regresar.
      if (!live.current) return
      clearStoredAttempt(activeAttempt)
      setPending(null)
      setCart([])
      navigate(`/admin/ventas/${receipt.id}`, { replace: true, state: { created: true, repeated: Boolean(receipt.repetida), number: receipt.numero } })
    } catch (error) {
      if (!live.current) return
      if (!sent) {
        setMessage(error.message || 'No se pudo preparar la venta. No se envió ninguna operación.')
        return
      }
      if (isDefinitePosFailure(error)) {
        try { clearStoredAttempt(activeAttempt) } catch {
          setMessage('No se pudo limpiar la solicitud almacenada. No inicies otra venta hasta revisar esta operación.')
          return
        }
        setPending(null)
        setMessage(`${error.message} Revisá el carrito y confirmá nuevamente después de cotizar.`)
        setRevision(n => n + 1)
        void refreshProducts()
      } else {
        setMessage(`${error.message || 'No se recibió una confirmación válida.'} La operación quedó pendiente: reintentá la misma venta, sin generar otra.`)
      }
    } finally {
      busy.current = false
      if (live.current) setSubmitting(false)
    }
  }

  return <div className="pos-v2" data-mobile-view={mobileView} data-mobile-cart={cart.length ? "filled" : "empty"}>
    <div className="admin-page-header compact-page-header">
      <div><Link className="back-link" to="/admin/ventas/historial"><ArrowLeft size={15}/> Volver al historial</Link>
        <span className="section-kicker">Punto de venta</span>
        <h1>Nueva venta presencial</h1>
        <p>Precios por referencia, descuentos manuales y stock disponible. La API valida la cotización antes de registrar la operación.</p>
      </div>
      <button type="button" className="btn btn-secondary pos-v2-refresh" disabled={locked || catalogLoading}
        onClick={retryQuote}><RefreshCw size={17}/> Actualizar catálogo</button>
    </div>
    {storageError && <div role="alert" className="notice-error">{storageError} No se permitirán nuevas ventas hasta recuperar o revisar la sesión del navegador.</div>}
    {message && <div ref={errorRef} role="alert" className="notice-error pos-mobile-alert">{message}</div>}
    {pending && <section className="pos-v2-pending" aria-live="polite">
      <div><strong>{submitting ? 'Confirmando venta…' : 'Operación pendiente de resolver'}</strong>
        <p>{pending.payload.items.length} referencias · {posMoney(pending.quote.total)} · {pending.payload.metodoPago}</p>
        <small>La solicitud está guardada en esta pestaña. No generes otra venta si aún no conocés el resultado.</small>
      </div>
      <button type="button" className="btn btn-primary" disabled={submitting} onClick={() => submit(pending)}>
        {submitting ? <Loader2 size={17} className="pos-v2-spin"/> : <RefreshCw size={17}/>}
        {submitting ? 'Procesando…' : 'Reintentar misma venta'}
      </button>
    </section>}
    <div ref={mobileNavAnchor} className="pos-mobile-nav-anchor" aria-hidden="true"/>
    <nav ref={mobileNav} className="pos-mobile-nav" aria-label="Pasos del punto de venta">
      <button type="button" aria-pressed={mobileView === 'catalog'} onClick={() => showMobileView('catalog')}><Package size={18}/><span>Catálogo</span></button>
      <button type="button" aria-pressed={mobileView === 'cart'} onClick={() => showMobileView('cart')}><ShoppingCart size={18}/><span>Carrito{cart.length > 0 ? ' (' + cart.length + ')' : ''}</span></button>
      <button type="button" aria-pressed={mobileView === 'review'} onClick={() => showMobileView('review')}><ClipboardList size={18}/><span>Resumen</span></button>
    </nav>
    <a className="pos-v2-cart-jump" href="#pos-current-cart"><ShoppingCart size={18}/> Venta actual · {totalUnits} u. <ArrowDown size={16}/></a>
    <div className="pos-v2-layout">
      <section className="admin-panel pos-v2-catalog">
        <div className="panel-title-row"><div><h2>Productos disponibles</h2><p>Cada tarjeta corresponde a una referencia vendible.</p></div><Package size={22}/></div>
        <div className="search-box"><Search size={18} aria-hidden="true"/>
          <input ref={searchRef} value={query} disabled={locked} onChange={e => setSearch(e.target.value)}
            type="search" inputMode="search" enterKeyHint="search" autoComplete="off"
            aria-label="Buscar referencias" placeholder="Producto, SKU, código o marca…"/>
          {query && <button type="button" className="pos-mobile-search-clear" aria-label="Limpiar búsqueda" disabled={locked}
            onClick={() => { setSearch(''); searchRef.current?.focus() }}><X size={18}/></button>}
        </div>
        <div className="pos-mobile-filters">
          <label><span>Categoría</span><select aria-label="Filtrar categoría" disabled={locked} value={category}
            onChange={e => { setCategory(e.target.value); setLimit(pageSize) }}><option value="">Todas</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label><span>Marca</span><select aria-label="Filtrar marca" disabled={locked} value={brand}
            onChange={e => { setBrand(e.target.value); setLimit(pageSize) }}><option value="">Todas</option>
            {brands.map(b => <option key={b} value={b}>{b}</option>)}</select></label>
        </div>
        {catalogError && <div role="alert" className="notice-error">{catalogError} <button type="button" disabled={locked} onClick={refreshProducts}>Reintentar</button></div>}
        <div className="pos-mobile-catalog-toolbar">
          <p className="pos-v2-count">{catalogLoading ? 'Actualizando referencias…' : `${matches.length} referencias disponibles`}</p>
          <div className="pos-mobile-layout-toggle" aria-label="Vista del catálogo">
            <button type="button" aria-label="Vista tarjetas" aria-pressed={cardView === 'grid'} onClick={() => setCardView('grid')}><Grid2X2 size={18}/></button>
            <button type="button" aria-label="Vista lista" aria-pressed={cardView === 'list'} onClick={() => setCardView('list')}><List size={19}/></button>
          </div>
        </div>
        {!catalogLoading && !matches.length && !catalogError && <div className="empty-agenda">No encontramos referencias con stock disponible.
          {(query || (compact && (category || brand))) && <button type="button" className="btn btn-secondary pos-mobile-reset" disabled={locked}
            onClick={resetMobileFilters}>Limpiar búsqueda y filtros</button>}</div>}
        <div className="pos-v2-grid" data-card-view={cardView}>
          {matches.slice(0, limit).map(r => <ReferenceCard key={r.variantId} reference={r}
            quantity={cartById.get(r.variantId)?.quantity} onAdd={add} disabled={locked || (!cartById.has(r.variantId) && cart.length >= POS_MAX_LINES)}/>)}
        </div>
        {matches.length > limit && <button type="button" className="btn btn-secondary full-width pos-v2-more"
          onClick={() => setLimit(n => n + pageSize)}><ChevronDown size={17}/> Mostrar más ({matches.length - limit})</button>}
      </section>

      <aside className="admin-panel pos-v2-cart" id="pos-current-cart" aria-label="Venta actual">
        <div className="panel-title-row"><div><h2>Venta actual</h2><p>{totalUnits} unidades · {cart.length} referencias</p></div><ShoppingCart size={23}/></div>
        <div className="pos-v2-cart-body">
        <div className="pos-v2-lines">
          {!cart.length && <div className="pos-v2-empty"><ShoppingCart size={28}/><strong>El carrito está vacío</strong><span>Seleccioná una referencia para comenzar.</span><button type="button" className="btn btn-secondary pos-mobile-empty-action" onClick={() => showMobileView('catalog')}>Explorar catálogo</button></div>}
          {cart.map(row => <CartLine key={row.variantId} row={row} reference={referencesById.get(row.variantId)}
            quoted={quotedById.get(row.variantId)} onChange={patch => patchRow(row.variantId, patch)} onRemove={() => remove(row.variantId)} disabled={locked}/>)}
        </div>
        <section className="pos-v2-section pos-mobile-review-section">
          <h3>Cliente y pago</h3>
          <div className="pos-v2-customer">
            <label><span>Cliente (opcional)</span><input value={customer.name} disabled={locked} maxLength={160}
              onChange={e => setCustomer(c => ({...c, name: e.target.value}))} placeholder="Venta mostrador"/></label>
            <label><span>Teléfono (opcional)</span><input type="tel" value={customer.phone} disabled={locked} maxLength={50}
              onChange={e => setCustomer(c => ({...c, phone: e.target.value}))} placeholder="Número de contacto"/></label>
          </div>
          <label><span>Medio de pago</span><select aria-label="Medio de pago" value={payment} disabled={locked} onChange={changePayment}>
            {POS_PAYMENTS.map(p => <option key={p.value} value={p.value} disabled={restricted && p.restricted}>{p.label}</option>)}
          </select></label>
          {restricted && <p className={`pos-v2-payment-note ${paymentInvalid ? 'pos-v2-error-text' : ''}`} role={paymentInvalid ? 'alert' : undefined}>
            {paymentInvalid ? 'Seleccioná efectivo o transferencia para continuar.' : 'La presencia de productos en oferta o mayoristas limita el pago a efectivo o transferencia.'}
          </p>}
          <label><span>Observaciones (opcional)</span><textarea value={customer.notes} disabled={locked} maxLength={1000}
            onChange={e => setCustomer(c => ({...c, notes: e.target.value}))} placeholder="Notas de la operación" rows={2}/></label>
        </section>
        <section className="pos-v2-section pos-mobile-review-section">
          <h3>Descuento general</h3>
          <p>Se aplica sobre el saldo después de los descuentos individuales.</p>
          <DiscountFields type={discount.type} value={discount.value} label="Descuento del carrito" disabled={locked}
            onType={type => { setMessage(''); setDiscount({type, value: type === 'none' ? '' : '0'}) }}
            onValue={value => { setMessage(''); setDiscount(d => ({...d, value})) }}/>
        </section>
        </div>
        <div className="pos-v2-summary" aria-live="polite" aria-busy={quoting}>
          {request.error && !pending && <div className="pos-v2-error-text" role="alert">{request.error}</div>}
          {quoteError && <div className="notice-error" role="alert">{quoteError}
            <button type="button" onClick={retryQuote} className="btn btn-secondary full-width">Volver a cotizar</button></div>}
          {quoting && <div className="pos-v2-quote-status"><Loader2 className="pos-v2-spin" size={16}/> Actualizando cotización…</div>}
          {currentQuote && <div className="pos-v2-quote-status pos-v2-wholesale"><CheckCircle2 size={16}/>{pending ? 'Importes de la solicitud pendiente' : 'Cotización validada por la API'}</div>}
          <div className="pos-v2-total-row"><span>Subtotal comercial</span><b>{posMoney(currentQuote?.subtotal)}</b></div>
          <div className="pos-v2-total-row pos-v2-discount-total"><span>Descuentos individuales</span><b>{currentQuote ? `− ${posMoney(currentQuote.descuentoLineas)}` : '—'}</b></div>
          <div className="pos-v2-total-row pos-v2-discount-total"><span>Descuento general</span><b>{currentQuote ? `− ${posMoney(currentQuote.descuentoCarrito)}` : '—'}</b></div>
          <div className="pos-v2-total"><span>Total a cobrar</span><strong>{posMoney(currentQuote?.total)}</strong></div>
        </div>
        {!pending && <CommercialPdfActions kind="quote"
          disabled={locked || !currentQuote || !request.payload || quoting || !!quoteError || paymentInvalid}
          getDocument={() => buildQuoteDocument({ quote: currentQuote, customer, payment, settings: data?.settings })}/>}
        {!pending && <button type="button" className="btn btn-primary full-width pos-v2-confirm"
          disabled={locked || !currentQuote || !request.payload || quoting || !!quoteError || paymentInvalid}
          onClick={() => submit()}><CheckCircle2 size={19}/> Confirmar venta</button>}
        <small className="pos-v2-footnote">La cotización no reserva stock ni registra caja. Solo se afecta el inventario al confirmar.</small>
      </aside>
    </div>
    {cart.length > 0 && mobileView !== 'review' && <div className="pos-mobile-bottom" aria-label="Acceso a la venta actual">
      <div className="pos-mobile-bottom-info" aria-live="polite">
        <span>{totalUnits} unidades · {cart.length} ref.</span>
        <strong>{currentQuote ? posMoney(currentQuote.total) : quoting ? 'Cotizando…' : 'Sin total validado'}</strong>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => showMobileView(mobileView === 'catalog' ? 'cart' : 'review')}>
        {mobileView === 'catalog' ? 'Ver carrito' : 'Ver resumen'} <ArrowRight size={17}/>
      </button>
    </div>}
  </div>
}
