import { useRef, useState, type FormEvent } from 'react'
import Decimal from 'decimal.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import { getInventoryValuation } from '../../lib/inventoryValuationService'
import { applyMinimumSellingPrice, calculateSellingPrice } from '../../lib/pricing'
import { calculateSale, type Discount, type SaleCalculation } from '../../lib/salesCalculations'
import { postSale, type PostSaleResult } from '../../lib/salesService'
import { postSaleReturn } from '../../lib/salesReturnService'
import { getAverageUnitCost } from '../../lib/weightedAverage'
import type { Product } from '../../types/catalog'
import type {
  PaymentMethod,
  SalePayment,
  SaleRefund,
  SaleReturn,
  SaleReturnLine,
  SalesInvoice,
  SalesInvoiceStatus,
  SalesLine,
} from '../../types/sales'
import './sales.css'

interface SalesProduct {
  product: Product
  quantityOnHand: string
  valuationStatus: 'valued' | 'unvalued'
  manualSellingPrice?: string
  minimumSellingPrice?: string
  recommendedSellingPrice?: string
}

interface CartLine {
  id: string
  productId: string
  quantity: string
  unitPrice: string
  discountKind: Discount['kind']
  discountValue: string
}

interface SalesHistoryDetail {
  invoice: SalesInvoice
  lines: SalesLine[]
  payments: SalePayment[]
  returns: SaleReturn[]
  returnLines: SaleReturnLine[]
  refunds: SaleRefund[]
}

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
]

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function normalize(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

function toDiscount(kind: Discount['kind'], value: string): Discount {
  return kind === 'none' ? { kind } : { kind, value }
}

function getPaymentMethodLabel(method: PaymentMethod): string {
  return paymentMethods.find((item) => item.value === method)?.label ?? method
}

function money(value: string): string {
  return `₹${value}`
}

function statusLabel(status: SalesInvoiceStatus): string {
  switch (status) {
    case 'completed':
      return 'Completed'
    case 'partially_returned':
      return 'Partially returned'
    case 'returned':
      return 'Returned'
    case 'voided':
      return 'Voided'
  }
}

async function loadSalesHistoryDetail(
  saleId: string | null,
): Promise<SalesHistoryDetail | undefined> {
  if (!saleId) return undefined

  const [invoice, lines, payments, returns, refunds] = await Promise.all([
    db.salesInvoices.get(saleId),
    db.salesLines.where('invoiceId').equals(saleId).toArray(),
    db.salePayments.where('invoiceId').equals(saleId).toArray(),
    db.saleReturns.where('saleId').equals(saleId).toArray(),
    db.saleRefunds.where('saleId').equals(saleId).toArray(),
  ])

  if (!invoice) return undefined

  const returnIds = returns.map((saleReturn) => saleReturn.id)
  const returnLines =
    returnIds.length === 0
      ? []
      : await db.saleReturnLines.where('returnId').anyOf(returnIds).toArray()

  return { invoice, lines, payments, returns, returnLines, refunds }
}

async function loadSalesProducts(): Promise<SalesProduct[]> {
  const products = await db.products
    .orderBy('shopNameEn')
    .filter((product) => !product.isArchived)
    .toArray()

  return Promise.all(
    products.map(async (product) => {
      const [valuation, policy] = await Promise.all([
        getInventoryValuation(product.id),
        db.pricingPolicies.get(product.id),
      ])
      const averageUnitCost =
        valuation.status === 'valued' ? getAverageUnitCost(valuation) : null
      let recommendedSellingPrice: string | undefined

      if (policy && averageUnitCost !== null) {
        const recommendation = calculateSellingPrice(averageUnitCost, {
          kind: policy.targetKind,
          value: policy.targetValue,
        }).recommendedPrice
        recommendedSellingPrice = policy.minimumSellingPrice
          ? applyMinimumSellingPrice(
              recommendation,
              policy.minimumSellingPrice,
            )
          : recommendation
      }

      return {
        product,
        quantityOnHand: valuation.quantityOnHand,
        valuationStatus: valuation.status,
        manualSellingPrice: policy?.manualSellingPrice,
        minimumSellingPrice: policy?.minimumSellingPrice,
        recommendedSellingPrice,
      }
    }),
  )
}

function SalesPage() {
  const catalogue = useLiveQuery(loadSalesProducts, [])
  const customers = useLiveQuery(
    () => db.customers.orderBy('name').toArray(),
    [],
  )
  const history = useLiveQuery(
    () => db.salesInvoices.orderBy('createdAt').reverse().limit(50).toArray(),
    [],
  )
  const [search, setSearch] = useState('')
  const [historySearch, setHistorySearch] = useState('')
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [invoiceDiscountKind, setInvoiceDiscountKind] =
    useState<Discount['kind']>('none')
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState('')
  const [amountPaid, setAmountPaid] = useState('0.00')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<PostSaleResult>()
  const [saleId, setSaleId] = useState(() => crypto.randomUUID())
  const submissionLock = useRef(false)
  const [returningLineId, setReturningLineId] = useState('')
  const [returnQuantity, setReturnQuantity] = useState('')
  const [returnReason, setReturnReason] = useState('')
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash')
  const [isReturning, setIsReturning] = useState(false)
  const [returnError, setReturnError] = useState('')
  const [returnSuccess, setReturnSuccess] = useState('')
  const returnLock = useRef(false)
  const saleDetail = useLiveQuery(
    () => loadSalesHistoryDetail(selectedSaleId),
    [selectedSaleId],
  )

  const filteredHistory = (history ?? []).filter((invoice) =>
    normalize([
      invoice.receiptCode,
      invoice.customerName ?? '',
      invoice.customerPhone ?? '',
    ].join(' ')).includes(normalize(historySearch)),
  )

  const matchingProducts = (catalogue ?? []).filter(({ product }) =>
    normalize([
      product.shopNameEn,
      product.shopNameGu,
      product.originalName,
      product.manufacturerName ?? '',
      product.sku,
    ].join(' ')).includes(normalize(search)),
  )

  let calculation: SaleCalculation | undefined
  let calculationError = ''

  if (cart.length > 0) {
    try {
      calculation = calculateSale(
        cart.map((line) => ({
          id: line.id,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unitCost: null,
          minimumUnitPrice: catalogue?.find(
            ({ product }) => product.id === line.productId,
          )?.minimumSellingPrice,
          discount: toDiscount(line.discountKind, line.discountValue),
        })),
        toDiscount(invoiceDiscountKind, invoiceDiscountValue),
        amountPaid,
      )
    } catch (calculationFailure) {
      calculationError = getErrorMessage(calculationFailure)
    }
  }

  function addProduct(item: SalesProduct) {
    setError('')
    setReceipt(undefined)

    setCart((current) => {
      const existing = current.find((line) => line.productId === item.product.id)

      if (existing) {
        const quantity = new Decimal(existing.quantity)

        if (quantity.isFinite() && quantity.gt(0)) {
          return current.map((line) =>
            line.productId === item.product.id
              ? { ...line, quantity: quantity.plus(1).toFixed(6) }
              : line,
          )
        }

        return current
      }

      return [
        ...current,
        {
          id: crypto.randomUUID(),
          productId: item.product.id,
          quantity: '1',
          unitPrice:
            item.manualSellingPrice ?? item.recommendedSellingPrice ?? '',
          discountKind: 'none',
          discountValue: '',
        },
      ]
    })
  }

  function updateLine<K extends keyof CartLine>(
    lineId: string,
    field: K,
    value: CartLine[K],
  ) {
    setError('')
    setCart((current) =>
      current.map((line) =>
        line.id === lineId ? { ...line, [field]: value } : line,
      ),
    )
  }

  async function submitSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submissionLock.current || !calculation || !catalogue) return

    submissionLock.current = true
    setIsSubmitting(true)
    setError('')

    try {
      const result = await postSale({
        id: saleId,
        customerId: selectedCustomerId || undefined,
        customerName,
        customerPhone,
        lines: cart.map((line) => ({
          id: line.id,
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discount: toDiscount(line.discountKind, line.discountValue),
        })),
        invoiceDiscount: toDiscount(invoiceDiscountKind, invoiceDiscountValue),
        amountPaid,
        paymentMethod,
      })

      setReceipt(result)
      setCart([])
      setSearch('')
      setCustomerName('')
      setCustomerPhone('')
      setSelectedCustomerId('')
      setInvoiceDiscountKind('none')
      setInvoiceDiscountValue('')
      setAmountPaid('0.00')
      setPaymentMethod('cash')
      setSaleId(crypto.randomUUID())
    } catch (postError) {
      setError(getErrorMessage(postError))
    } finally {
      submissionLock.current = false
      setIsSubmitting(false)
    }
  }

  function startReturn(line: SalesLine) {
    const alreadyReturned = saleDetail?.returnLines
      .filter((returnLine) => returnLine.saleLineId === line.id)
      .reduce(
        (total, returnLine) => total.plus(new Decimal(returnLine.quantity)),
        new Decimal(0),
      ) ?? new Decimal(0)
    const remaining = new Decimal(line.quantity).minus(alreadyReturned)

    setReturningLineId(line.id)
    setReturnQuantity(remaining.toFixed(6))
    setReturnReason('')
    setReturnError('')
    setReturnSuccess('')
  }

  async function submitReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (returnLock.current || !selectedSaleId || !returningLineId) return

    returnLock.current = true
    setIsReturning(true)
    setReturnError('')
    setReturnSuccess('')

    try {
      const result = await postSaleReturn({
        id: crypto.randomUUID(),
        saleId: selectedSaleId,
        reason: returnReason,
        lines: [{ saleLineId: returningLineId, quantity: returnQuantity }],
        refundMethod,
      })

      setReturnSuccess(
        `Return posted: ${money(result.saleReturn.returnAmount)} returned` +
          (result.refund
            ? `; ${money(result.refund.amount)} refunded by ${getPaymentMethodLabel(result.refund.method)}.`
            : '; no cash refund is due.'),
      )
      setReturningLineId('')
      setReturnQuantity('')
      setReturnReason('')
    } catch (postError) {
      setReturnError(getErrorMessage(postError))
    } finally {
      returnLock.current = false
      setIsReturning(false)
    }
  }

  return (
    <section className="sales-page">
      <div className="sales-heading">
        <div>
          <p className="eyebrow">Point of sale</p>
          <h2>Sales &amp; billing</h2>
          <p className="catalog-description">
            Create a non-GST receipt. Finalizing a sale updates stock and weighted-average
            inventory value together.
          </p>
        </div>
      </div>

      {receipt && (
        <article className="sales-receipt" aria-labelledby="receipt-heading">
          <div className="sales-section-heading">
            <div>
              <p className="eyebrow">Sale completed</p>
              <h3 id="receipt-heading">Receipt {receipt.invoice.receiptCode}</h3>
              <p className="sales-muted">
                {new Date(receipt.invoice.createdAt).toLocaleString()}
              </p>
            </div>
            <button
              className="sales-secondary"
              type="button"
              onClick={() => window.print()}
            >
              Print receipt
            </button>
          </div>
          {receipt.invoice.customerName && (
            <p className="sales-receipt-customer">
              Customer: {receipt.invoice.customerName}
              {receipt.invoice.customerPhone
                ? ` · ${receipt.invoice.customerPhone}`
                : ''}
            </p>
          )}
          <div className="sales-receipt-lines">
            {receipt.lines.map((line) => (
              <div className="sales-receipt-line" key={line.id}>
                <span>
                  {line.productNameSnapshot} × {line.quantity} {line.unitSnapshot}
                </span>
                <strong>{money(line.netAmount)}</strong>
              </div>
            ))}
          </div>
          <dl className="sales-summary">
            <dt>Subtotal</dt>
            <dd>{money(receipt.invoice.subtotalBeforeDiscounts)}</dd>
            <dt>Discounts</dt>
            <dd>
              {money(
                new Decimal(receipt.invoice.lineDiscountTotal)
                  .plus(receipt.invoice.invoiceDiscountTotal)
                  .toFixed(2),
              )}
            </dd>
            <dt>Total</dt>
            <dd>{money(receipt.invoice.totalPayable)}</dd>
            <dt>Paid</dt>
            <dd>{money(receipt.invoice.amountPaid)}</dd>
            <dt>Payment method</dt>
            <dd>
              {receipt.payment
                ? getPaymentMethodLabel(receipt.payment.method)
                : 'Not received'}
            </dd>
            <dt>Balance due</dt>
            <dd>{money(receipt.invoice.balanceDue)}</dd>
          </dl>
          <p className="sales-receipt-note">
            Non-GST receipt · This document does not show GST.
          </p>
        </article>
      )}

      {error && <p className="sales-error" role="alert">{error}</p>}

      <form className="sales-layout" onSubmit={submitSale}>
        <div className="sales-main">
          <section className="sales-card">
            <div className="sales-section-heading">
              <div>
                <h3>Add products</h3>
                <p className="sales-muted">Search by name, manufacturer, or SKU.</p>
              </div>
            </div>
            <label className="sales-label">
              Product search
              <input
                aria-label="Search products for sale"
                autoComplete="off"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Type a product name or SKU"
              />
            </label>

            {catalogue === undefined ? (
              <p className="sales-muted">Loading active products…</p>
            ) : matchingProducts.length === 0 ? (
              <p className="sales-muted">
                {catalogue.length === 0
                  ? 'Add products to the catalogue before creating a sale.'
                  : 'No active products match this search.'}
              </p>
            ) : (
              <div className="sales-product-results">
                {matchingProducts.slice(0, 8).map((item) => {
                  const quantity = new Decimal(item.quantityOnHand)
                  const canSell =
                    item.valuationStatus === 'valued' && quantity.gt(0)

                  return (
                    <div className="sales-product-result" key={item.product.id}>
                      <div>
                        <strong>{item.product.shopNameEn}</strong>
                        <span>
                          {item.product.sku || 'No SKU'} · {item.product.stockUnit} ·{' '}
                          {item.valuationStatus === 'unvalued'
                            ? 'Unvalued stock'
                            : `${quantity.toFixed(6)} available`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="sales-secondary"
                        disabled={!canSell || isSubmitting}
                        onClick={() => addProduct(item)}
                      >
                        {canSell ? 'Add' : 'Unavailable'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="sales-card">
            <div className="sales-section-heading">
              <div>
                <h3>Cart</h3>
                <p className="sales-muted">
                  Enter quantities and selling prices in the product stock unit.
                </p>
              </div>
            </div>

            {cart.length === 0 ? (
              <p className="sales-muted">Search for a product to start a receipt.</p>
            ) : (
              <div className="sales-cart">
                {cart.map((line) => {
                  const product = catalogue?.find(
                    (item) => item.product.id === line.productId,
                  )?.product

                  return (
                    <article className="sales-cart-line" key={line.id}>
                      <div className="sales-cart-title">
                        <div>
                          <strong>{product?.shopNameEn ?? 'Product unavailable'}</strong>
                          <span>{product?.sku || 'No SKU'} · {product?.stockUnit}</span>
                        </div>
                        <button
                          type="button"
                          className="sales-remove"
                          disabled={isSubmitting}
                          onClick={() => {
                            setError('')
                            setCart((current) =>
                              current.filter((item) => item.id !== line.id),
                            )
                          }}
                        >
                          Remove
                        </button>
                      </div>
                      <div className="sales-line-fields">
                        <label className="sales-label">
                          Quantity
                          <input
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(event) =>
                              updateLine(line.id, 'quantity', event.target.value)
                            }
                            required
                          />
                        </label>
                        <label className="sales-label">
                          Unit price (₹)
                          <input
                            inputMode="decimal"
                            value={line.unitPrice}
                            onChange={(event) =>
                              updateLine(line.id, 'unitPrice', event.target.value)
                            }
                            placeholder={
                              catalogue?.find(
                                (item) => item.product.id === line.productId,
                              )?.minimumSellingPrice
                                ? 'Enter price at or above minimum'
                                : 'Enter selling price'
                            }
                            required
                          />
                        </label>
                        <label className="sales-label">
                          Discount
                          <select
                            value={line.discountKind}
                            onChange={(event) =>
                              updateLine(
                                line.id,
                                'discountKind',
                                event.target.value as Discount['kind'],
                              )
                            }
                          >
                            <option value="none">None</option>
                            <option value="percentage">Percentage</option>
                            <option value="fixed">Fixed amount</option>
                          </select>
                        </label>
                        {line.discountKind !== 'none' && (
                          <label className="sales-label">
                            {line.discountKind === 'percentage'
                              ? 'Discount (%)'
                              : 'Discount (₹)'}
                            <input
                              inputMode="decimal"
                              value={line.discountValue}
                              onChange={(event) =>
                                updateLine(line.id, 'discountValue', event.target.value)
                              }
                              required
                            />
                          </label>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          <section className="sales-card">
            <h3>Customer details</h3>
            <div className="sales-grid">
              <label className="sales-label">
                Saved customer account
                <select
                  value={selectedCustomerId}
                  onChange={(event) => {
                    const customerId = event.target.value
                    const customer = customers?.find(
                      (item) => item.id === customerId,
                    )
                    setSelectedCustomerId(customerId)
                    setCustomerName(customer?.name ?? '')
                    setCustomerPhone(customer?.phone ?? '')
                  }}
                >
                  <option value="">Walk-in / create from sale details</option>
                  {(customers ?? []).map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}{customer.phone ? ` · ${customer.phone}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sales-label">
                Customer name
                <input
                  value={customerName}
                  onChange={(event) => {
                    setSelectedCustomerId('')
                    setCustomerName(event.target.value)
                  }}
                  maxLength={150}
                />
              </label>
              <label className="sales-label">
                Phone number
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(event) => {
                    setSelectedCustomerId('')
                    setCustomerPhone(event.target.value)
                  }}
                  maxLength={40}
                  required={customerPhone.trim().length > 0}
                />
              </label>
            </div>
          </section>
        </div>

        <aside className="sales-sidebar">
          <section className="sales-card">
            <h3>Payment &amp; total</h3>
            <div className="sales-grid">
              <label className="sales-label">
                Invoice discount
                <select
                  value={invoiceDiscountKind}
                  onChange={(event) =>
                    setInvoiceDiscountKind(event.target.value as Discount['kind'])
                  }
                >
                  <option value="none">None</option>
                  <option value="percentage">Percentage</option>
                  <option value="fixed">Fixed amount</option>
                </select>
              </label>
              {invoiceDiscountKind !== 'none' && (
                <label className="sales-label">
                  {invoiceDiscountKind === 'percentage'
                    ? 'Discount (%)'
                    : 'Discount (₹)'}
                  <input
                    inputMode="decimal"
                    value={invoiceDiscountValue}
                    onChange={(event) => setInvoiceDiscountValue(event.target.value)}
                    required
                  />
                </label>
              )}
              <label className="sales-label">
                Payment method
                <select
                  value={paymentMethod}
                  onChange={(event) =>
                    setPaymentMethod(event.target.value as PaymentMethod)
                  }
                >
                  {paymentMethods.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sales-label">
                Amount received (₹)
                <input
                  inputMode="decimal"
                  value={amountPaid}
                  onChange={(event) => setAmountPaid(event.target.value)}
                  required
                />
              </label>
            </div>

            {calculation && (
              <dl className="sales-summary">
                <dt>Subtotal</dt>
                <dd>{money(calculation.subtotalBeforeDiscounts)}</dd>
                <dt>Line discounts</dt>
                <dd>−{money(calculation.lineDiscountTotal)}</dd>
                <dt>Invoice discount</dt>
                <dd>−{money(calculation.invoiceDiscountTotal)}</dd>
                <dt className="sales-total-label">Total payable</dt>
                <dd className="sales-total-value">{money(calculation.totalPayable)}</dd>
                <dt>Amount received</dt>
                <dd>{money(calculation.amountPaid)}</dd>
                <dt>Balance due</dt>
                <dd>{money(calculation.balanceDue)}</dd>
              </dl>
            )}

            {calculationError && (
              <p className="sales-error sales-calculation-error" role="alert">
                {calculationError}
              </p>
            )}

            <button
              type="submit"
              className="sales-submit"
              disabled={
                isSubmitting ||
                cart.length === 0 ||
                !calculation ||
                !catalogue
              }
            >
              {isSubmitting ? 'Posting sale…' : 'Complete sale'}
            </button>
            <p className="sales-footnote">
              This creates a non-GST receipt and posts the stock issue atomically.
            </p>
          </section>
        </aside>
      </form>

      <section className="sales-card sales-history" aria-labelledby="sales-history-heading">
        <div className="sales-section-heading">
          <div>
            <h3 id="sales-history-heading">Recent sales</h3>
            <p className="sales-muted">Open a receipt to review payments and process returns.</p>
          </div>
          <label className="sales-label sales-history-search">
            Search receipts
            <input
              value={historySearch}
              onChange={(event) => setHistorySearch(event.target.value)}
              placeholder="Receipt, customer, or phone"
            />
          </label>
        </div>

        {history === undefined ? (
          <p className="sales-muted">Loading sales history…</p>
        ) : filteredHistory.length === 0 ? (
          <p className="sales-muted">
            {history.length === 0
              ? 'Completed receipts will appear here.'
              : 'No receipts match this search.'}
          </p>
        ) : (
          <div className="sales-history-list">
            {filteredHistory.map((invoice) => (
              <button
                type="button"
                className={
                  selectedSaleId === invoice.id
                    ? 'sales-history-row is-selected'
                    : 'sales-history-row'
                }
                key={invoice.id}
                aria-pressed={selectedSaleId === invoice.id}
                onClick={() => {
                  setSelectedSaleId((current) =>
                    current === invoice.id ? null : invoice.id,
                  )
                  setReturningLineId('')
                  setReturnError('')
                  setReturnSuccess('')
                }}
              >
                <span>
                  <strong>{invoice.receiptCode}</strong>
                  <small>
                    {invoice.customerName || 'Walk-in customer'} ·{' '}
                    {new Date(invoice.createdAt).toLocaleString()}
                  </small>
                </span>
                <span className="sales-history-status">{statusLabel(invoice.status)}</span>
                <strong>{money(invoice.totalPayable)}</strong>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedSaleId && (
        saleDetail ? (
          <section className="sales-card sales-history-detail" aria-labelledby="sale-detail-heading">
            <div className="sales-section-heading">
              <div>
                <p className="eyebrow">{statusLabel(saleDetail.invoice.status)}</p>
                <h3 id="sale-detail-heading">
                  Receipt {saleDetail.invoice.receiptCode}
                </h3>
                <p className="sales-muted">
                  {new Date(saleDetail.invoice.createdAt).toLocaleString()}
                  {saleDetail.invoice.customerName
                    ? ` · ${saleDetail.invoice.customerName}`
                    : ' · Walk-in customer'}
                  {saleDetail.invoice.customerPhone
                    ? ` · ${saleDetail.invoice.customerPhone}`
                    : ''}
                </p>
              </div>
              <span className="sales-history-status">
                {statusLabel(saleDetail.invoice.status)}
              </span>
            </div>

            <dl className="sales-summary sales-detail-summary">
              <dt>Original total</dt>
              <dd>{money(saleDetail.invoice.totalPayable)}</dd>
              <dt>Returned value</dt>
              <dd>{money(saleDetail.invoice.returnedAmount ?? '0.00')}</dd>
              <dt>Net paid back</dt>
              <dd>{money(saleDetail.invoice.refundedAmount ?? '0.00')}</dd>
              <dt>Balance due</dt>
              <dd>{money(saleDetail.invoice.balanceDue)}</dd>
            </dl>

            <h4>Receipt items</h4>
            <div className="sales-detail-lines">
              {saleDetail.lines.map((line) => {
                const returnedQuantity = saleDetail.returnLines
                  .filter((returnLine) => returnLine.saleLineId === line.id)
                  .reduce(
                    (total, returnLine) =>
                      total.plus(new Decimal(returnLine.quantity)),
                    new Decimal(0),
                  )
                const remainingQuantity = new Decimal(line.quantity).minus(
                  returnedQuantity,
                )
                const canReturn =
                  saleDetail.invoice.status !== 'returned' &&
                  saleDetail.invoice.status !== 'voided' &&
                  remainingQuantity.gt(0)

                return (
                  <div className="sales-detail-line" key={line.id}>
                    <div>
                      <strong>{line.productNameSnapshot}</strong>
                      <span>
                        {line.quantity} {line.unitSnapshot} · {money(line.netAmount)}
                        {returnedQuantity.gt(0)
                          ? ` · ${returnedQuantity.toFixed(6)} returned`
                          : ''}
                      </span>
                    </div>
                    {canReturn && (
                      <button
                        type="button"
                        className="sales-secondary"
                        disabled={isReturning}
                        onClick={() => startReturn(line)}
                      >
                        Return item
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="sales-ledgers">
              <div>
                <h4>Payments</h4>
                {saleDetail.payments.length === 0 ? (
                  <p className="sales-muted">No payment was recorded.</p>
                ) : (
                  saleDetail.payments.map((payment) => (
                    <p className="sales-ledger-entry" key={payment.id}>
                      {money(payment.amount)} · {getPaymentMethodLabel(payment.method)} ·{' '}
                      {new Date(payment.createdAt).toLocaleString()}
                    </p>
                  ))
                )}
              </div>
              <div>
                <h4>Returns &amp; refunds</h4>
                {saleDetail.returns.length === 0 ? (
                  <p className="sales-muted">No returns recorded.</p>
                ) : (
                  saleDetail.returns.map((saleReturn) => (
                    <p className="sales-ledger-entry" key={saleReturn.id}>
                      {saleReturn.reason} · {money(saleReturn.returnAmount)} returned
                      {saleReturn.refundAmount !== '0.00'
                        ? ` · ${money(saleReturn.refundAmount)} refunded`
                        : ''}
                    </p>
                  ))
                )}
                {saleDetail.refunds.map((refund) => (
                  <p className="sales-ledger-entry sales-refund-entry" key={refund.id}>
                    Refund: {money(refund.amount)} ·{' '}
                    {getPaymentMethodLabel(refund.method)} ·{' '}
                    {new Date(refund.createdAt).toLocaleString()}
                  </p>
                ))}
              </div>
            </div>

            {returnSuccess && (
              <p className="sales-success" role="status">{returnSuccess}</p>
            )}

            {returningLineId && (
              <form className="sales-return-form" onSubmit={submitReturn}>
                <h4>
                  Return {saleDetail.lines.find((line) => line.id === returningLineId)
                    ?.productNameSnapshot ?? 'item'}
                </h4>
                <div className="sales-grid">
                  <label className="sales-label">
                    Quantity to return
                    <input
                      inputMode="decimal"
                      value={returnQuantity}
                      onChange={(event) => setReturnQuantity(event.target.value)}
                      required
                    />
                  </label>
                  <label className="sales-label">
                    Refund method, if money is due back
                    <select
                      value={refundMethod}
                      onChange={(event) =>
                        setRefundMethod(event.target.value as PaymentMethod)
                      }
                    >
                      {paymentMethods.map((method) => (
                        <option key={method.value} value={method.value}>
                          {method.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="sales-label sales-span-two">
                    Return reason
                    <input
                      value={returnReason}
                      onChange={(event) => setReturnReason(event.target.value)}
                      maxLength={300}
                      required
                    />
                  </label>
                </div>
                {returnError && <p className="sales-error" role="alert">{returnError}</p>}
                <div className="sales-return-actions">
                  <button type="submit" className="sales-submit" disabled={isReturning}>
                    {isReturning ? 'Posting return…' : 'Confirm return'}
                  </button>
                  <button
                    type="button"
                    className="sales-secondary"
                    disabled={isReturning}
                    onClick={() => {
                      setReturningLineId('')
                      setReturnError('')
                      setReturnSuccess('')
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>
        ) : (
          <p className="sales-muted">Loading receipt details…</p>
        )
      )}
    </section>
  )
}

export default SalesPage
