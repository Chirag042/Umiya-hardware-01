import { useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import {
  createSupplier,
  getSupplierLedger,
  recordSupplierPayment,
} from '../../lib/supplierService'
import type { PaymentMethod } from '../../types/sales'
import './suppliers.css'

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
]

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function money(value: string): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function methodLabel(method: PaymentMethod): string {
  return paymentMethods.find((item) => item.value === method)?.label ?? method
}

function SuppliersPage() {
  const suppliers = useLiveQuery(
    () => db.suppliers.orderBy('name').toArray(),
    [],
  )
  const [selectedSupplierId, setSelectedSupplierId] = useState('')
  const ledger = useLiveQuery(
    () =>
      selectedSupplierId
        ? getSupplierLedger(selectedSupplierId)
        : Promise.resolve(undefined),
    [selectedSupplierId],
  )
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [createError, setCreateError] = useState('')
  const [createSuccess, setCreateSuccess] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [purchaseId, setPurchaseId] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentId, setPaymentId] = useState(() => crypto.randomUUID())
  const [paymentError, setPaymentError] = useState('')
  const [paymentSuccess, setPaymentSuccess] = useState('')
  const [isPaying, setIsPaying] = useState(false)
  const paymentLock = useRef(false)

  const filteredSuppliers = (suppliers ?? []).filter((supplier) =>
    `${supplier.name} ${supplier.phone ?? ''}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  )

  async function submitSupplier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsCreating(true)
    setCreateError('')
    setCreateSuccess('')
    try {
      const supplier = await createSupplier({ name, phone })
      setSelectedSupplierId(supplier.id)
      setName('')
      setPhone('')
      setCreateSuccess('Supplier account created.')
    } catch (failure) {
      setCreateError(message(failure))
    } finally {
      setIsCreating(false)
    }
  }

  function startPayment(id: string, balanceDue: string) {
    setPurchaseId(id)
    setPaymentAmount(balanceDue)
    setPaymentError('')
    setPaymentSuccess('')
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (paymentLock.current || !selectedSupplierId || !purchaseId) return
    paymentLock.current = true
    setIsPaying(true)
    setPaymentError('')
    setPaymentSuccess('')
    try {
      const result = await recordSupplierPayment({
        id: paymentId,
        supplierId: selectedSupplierId,
        purchaseId,
        amount: paymentAmount,
        method: paymentMethod,
      })
      setPaymentSuccess(
        `${money(result.payment.amount)} recorded for ${result.purchase.supplierInvoiceNumber ?? result.purchase.id}.`,
      )
      setPurchaseId('')
      setPaymentAmount('')
      setPaymentId(crypto.randomUUID())
    } catch (failure) {
      setPaymentError(message(failure))
    } finally {
      paymentLock.current = false
      setIsPaying(false)
    }
  }

  return (
    <section className="suppliers-page">
      <header className="suppliers-heading">
        <div>
          <p className="eyebrow">Purchasing accounts</p>
          <h2>Suppliers &amp; payables</h2>
          <p className="catalog-description">
            Review posted supplier invoices and record payments against their balances.
          </p>
        </div>
      </header>

      <div className="suppliers-layout">
        <aside className="suppliers-sidebar">
          <section className="suppliers-card">
            <h3>Supplier accounts</h3>
            <label className="suppliers-label">
              Search suppliers
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name or phone"
              />
            </label>
            {suppliers === undefined ? (
              <p className="suppliers-muted">Loading suppliers…</p>
            ) : filteredSuppliers.length === 0 ? (
              <p className="suppliers-muted">No matching suppliers.</p>
            ) : (
              <div className="suppliers-list">
                {filteredSuppliers.map((supplier) => (
                  <button
                    className={
                      selectedSupplierId === supplier.id
                        ? 'suppliers-list-row is-selected'
                        : 'suppliers-list-row'
                    }
                    key={supplier.id}
                    type="button"
                    aria-pressed={selectedSupplierId === supplier.id}
                    onClick={() => {
                      setSelectedSupplierId(supplier.id)
                      setPurchaseId('')
                      setPaymentError('')
                      setPaymentSuccess('')
                    }}
                  >
                    <strong>{supplier.name}</strong>
                    <span>{supplier.phone || 'No phone number'}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <form className="suppliers-card" onSubmit={submitSupplier}>
            <h3>Add a supplier</h3>
            <label className="suppliers-label">
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={150}
                required
              />
            </label>
            <label className="suppliers-label">
              Phone (optional)
              <input
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={40}
              />
            </label>
            {createError && <p className="suppliers-error" role="alert">{createError}</p>}
            {createSuccess && <p className="suppliers-success" role="status">{createSuccess}</p>}
            <button type="submit" className="suppliers-submit" disabled={isCreating}>
              {isCreating ? 'Saving…' : 'Create supplier'}
            </button>
          </form>
        </aside>

        <main className="suppliers-main">
          {!selectedSupplierId ? (
            <section className="suppliers-card">
              <h3>Select a supplier</h3>
              <p className="suppliers-muted">
                Suppliers from existing purchases are linked to accounts automatically.
              </p>
            </section>
          ) : !ledger ? (
            <section className="suppliers-card">
              <p className="suppliers-muted">Loading supplier ledger…</p>
            </section>
          ) : (
            <>
              <section className="suppliers-card">
                <div className="suppliers-ledger-heading">
                  <div>
                    <h3>{ledger.supplier.name}</h3>
                    <p>{ledger.supplier.phone || 'No phone number'}</p>
                  </div>
                  <div className="suppliers-balance">
                    <span>Outstanding payable</span>
                    <strong>{money(ledger.totalOutstanding)}</strong>
                  </div>
                </div>
                {paymentSuccess && (
                  <p className="suppliers-success" role="status">{paymentSuccess}</p>
                )}
                <dl className="suppliers-summary">
                  <dt>Posted purchase invoices</dt>
                  <dd>{money(ledger.totalPurchased)}</dd>
                  <dt>Payments recorded</dt>
                  <dd>{money(ledger.totalPaid)}</dd>
                </dl>
                {ledger.purchases.length === 0 ? (
                  <p className="suppliers-muted">No posted purchases for this supplier.</p>
                ) : (
                  <div className="suppliers-invoices">
                    {ledger.purchases.map((purchase) => {
                      const payments = ledger.payments.filter(
                        (payment) => payment.purchaseId === purchase.id,
                      )
                      return (
                        <article className="suppliers-invoice" key={purchase.id}>
                          <div className="suppliers-invoice-heading">
                            <div>
                              <strong>{purchase.supplierInvoiceNumber || 'Purchase invoice'}</strong>
                              <span>{purchase.purchaseDate} · {purchase.id}</span>
                            </div>
                            <strong>{money(purchase.invoiceTotal)}</strong>
                          </div>
                          <dl className="suppliers-summary">
                            <dt>Paid</dt><dd>{money(purchase.amountPaid)}</dd>
                            <dt>Due</dt><dd>{money(purchase.balanceDue)}</dd>
                          </dl>
                          {payments.length > 0 && (
                            <div className="suppliers-payment-history">
                              {payments.map((payment) => (
                                <span key={payment.id}>
                                  {money(payment.amount)} · {methodLabel(payment.method)} ·{' '}
                                  {new Date(payment.createdAt).toLocaleString()}
                                </span>
                              ))}
                            </div>
                          )}
                          {Number(purchase.balanceDue) > 0 && (
                            <button
                              className="suppliers-secondary"
                              type="button"
                              onClick={() => startPayment(purchase.id, purchase.balanceDue)}
                            >
                              Record payment
                            </button>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              {purchaseId && (
                <form className="suppliers-card suppliers-payment-form" onSubmit={submitPayment}>
                  <h3>Record supplier payment</h3>
                  <p className="suppliers-muted">
                    {ledger.purchases.find((purchase) => purchase.id === purchaseId)?.supplierInvoiceNumber
                      || purchaseId}
                  </p>
                  <div className="suppliers-payment-fields">
                    <label className="suppliers-label">
                      Amount (₹)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={paymentAmount}
                        onChange={(event) => setPaymentAmount(event.target.value)}
                        required
                      />
                    </label>
                    <label className="suppliers-label">
                      Payment method
                      <select
                        value={paymentMethod}
                        onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                      >
                        {paymentMethods.map((method) => (
                          <option key={method.value} value={method.value}>{method.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {paymentError && <p className="suppliers-error" role="alert">{paymentError}</p>}
                  {paymentSuccess && <p className="suppliers-success" role="status">{paymentSuccess}</p>}
                  <div className="suppliers-actions">
                    <button className="suppliers-submit" type="submit" disabled={isPaying}>
                      {isPaying ? 'Recording…' : 'Save payment'}
                    </button>
                    <button
                      className="suppliers-secondary"
                      type="button"
                      onClick={() => setPurchaseId('')}
                      disabled={isPaying}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </main>
      </div>
      <p className="suppliers-note">
        Payables use supplier invoice line values plus entered invoice tax. Separately allocated
        freight and landed costs remain part of inventory cost, not supplier invoice balances.
      </p>
    </section>
  )
}

export default SuppliersPage
