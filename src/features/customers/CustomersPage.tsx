import { useRef, useState, type FormEvent } from 'react'
import Decimal from 'decimal.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import {
  collectCustomerPayment,
  createCustomer,
  getCustomerLedger,
} from '../../lib/customerService'
import type { PaymentMethod } from '../../types/sales'
import './customers.css'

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
  return `₹${value}`
}

function paymentMethodLabel(method: PaymentMethod): string {
  return paymentMethods.find((item) => item.value === method)?.label ?? method
}

function CustomersPage() {
  const customers = useLiveQuery(
    () => db.customers.orderBy('name').toArray(),
    [],
  )
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const ledger = useLiveQuery(
    () =>
      selectedCustomerId
        ? getCustomerLedger(selectedCustomerId)
        : Promise.resolve(undefined),
    [selectedCustomerId],
  )
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerError, setCustomerError] = useState('')
  const [customerSuccess, setCustomerSuccess] = useState('')
  const [isSavingCustomer, setIsSavingCustomer] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [paymentInvoiceId, setPaymentInvoiceId] = useState('')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentId, setPaymentId] = useState(() => crypto.randomUUID())
  const [paymentError, setPaymentError] = useState('')
  const [paymentSuccess, setPaymentSuccess] = useState('')
  const [isCollectingPayment, setIsCollectingPayment] = useState(false)
  const paymentLock = useRef(false)

  const filteredCustomers = (customers ?? []).filter((customer) =>
    `${customer.name} ${customer.phone ?? ''}`
      .toLowerCase()
      .includes(customerSearch.trim().toLowerCase()),
  )

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSavingCustomer(true)
    setCustomerError('')
    setCustomerSuccess('')

    try {
      const customer = await createCustomer({
        name: customerName,
        phone: customerPhone,
      })
      setSelectedCustomerId(customer.id)
      setCustomerName('')
      setCustomerPhone('')
      setCustomerSuccess('Customer account created.')
    } catch (saveError) {
      setCustomerError(message(saveError))
    } finally {
      setIsSavingCustomer(false)
    }
  }

  function startCollection(invoiceId: string, balanceDue: string) {
    setPaymentInvoiceId(invoiceId)
    setPaymentAmount(balanceDue)
    setPaymentError('')
    setPaymentSuccess('')
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (paymentLock.current || !selectedCustomerId || !paymentInvoiceId) return

    paymentLock.current = true
    setIsCollectingPayment(true)
    setPaymentError('')
    setPaymentSuccess('')

    try {
      const result = await collectCustomerPayment({
        id: paymentId,
        customerId: selectedCustomerId,
        invoiceId: paymentInvoiceId,
        amount: paymentAmount,
        method: paymentMethod,
      })
      setPaymentSuccess(
        `${money(result.payment.amount)} received by ${
          paymentMethods.find((item) => item.value === result.payment.method)?.label
        } for ${result.invoice.receiptCode}.`,
      )
      setPaymentInvoiceId('')
      setPaymentAmount('')
      setPaymentId(crypto.randomUUID())
    } catch (paymentFailure) {
      setPaymentError(message(paymentFailure))
    } finally {
      paymentLock.current = false
      setIsCollectingPayment(false)
    }
  }

  return (
    <section className="customers-page">
      <div className="customers-heading">
        <div>
          <p className="eyebrow">Accounts</p>
          <h2>Customers &amp; receivables</h2>
          <p className="catalog-description">
            Review customer balances and collect later payments against outstanding receipts.
          </p>
        </div>
      </div>

      <div className="customers-layout">
        <aside className="customers-sidebar">
          <section className="customers-card">
            <h3>Customer accounts</h3>
            <label className="customers-label">
              Search customers
              <input
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="Name or phone"
              />
            </label>
            {customers === undefined ? (
              <p className="customers-muted">Loading customers…</p>
            ) : filteredCustomers.length === 0 ? (
              <p className="customers-muted">No matching customer accounts.</p>
            ) : (
              <div className="customers-list">
                {filteredCustomers.map((customer) => (
                  <button
                    className={
                      selectedCustomerId === customer.id
                        ? 'customers-list-row is-selected'
                        : 'customers-list-row'
                    }
                    key={customer.id}
                    type="button"
                    aria-pressed={selectedCustomerId === customer.id}
                    onClick={() => {
                      setSelectedCustomerId(customer.id)
                      setPaymentInvoiceId('')
                      setPaymentError('')
                      setPaymentSuccess('')
                    }}
                  >
                    <strong>{customer.name}</strong>
                    <span>{customer.phone || 'No phone number'}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <form className="customers-card customers-create" onSubmit={saveCustomer}>
            <h3>Add a customer</h3>
            <label className="customers-label">
              Name
              <input
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                maxLength={150}
                required
              />
            </label>
            <label className="customers-label">
              Phone number
              <input
                type="tel"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                maxLength={40}
              />
            </label>
            {customerError && (
              <p className="customers-error" role="alert">{customerError}</p>
            )}
            {customerSuccess && (
              <p className="customers-success" role="status">{customerSuccess}</p>
            )}
            <button type="submit" className="customers-submit" disabled={isSavingCustomer}>
              {isSavingCustomer ? 'Saving…' : 'Create account'}
            </button>
          </form>
        </aside>

        <div className="customers-main">
          {!selectedCustomerId ? (
            <section className="customers-card">
              <h3>Select a customer</h3>
              <p className="customers-muted">
                Customer accounts are also created automatically when a named customer is
                attached to a sale.
              </p>
            </section>
          ) : !ledger ? (
            <section className="customers-card">
              <p className="customers-muted">Loading customer ledger…</p>
            </section>
          ) : (
            <>
              <section className="customers-card">
                <div className="customers-ledger-heading">
                  <div>
                    <p className="eyebrow">Customer ledger</p>
                    <h3>{ledger.customer.name}</h3>
                    <p className="customers-muted">
                      {ledger.customer.phone || 'No phone number'}
                    </p>
                  </div>
                  <div className="customers-outstanding">
                    <span>Outstanding balance</span>
                    <strong>{money(ledger.totalOutstanding)}</strong>
                  </div>
                </div>

                {ledger.invoices.length === 0 ? (
                  <p className="customers-muted">No receipts are linked to this account.</p>
                ) : (
                  <div className="customers-invoices">
                    {ledger.invoices.map((invoice) => {
                      const payments = ledger.payments.filter(
                        (payment) => payment.invoiceId === invoice.id,
                      )
                      const refunds = ledger.refunds.filter(
                        (refund) => refund.saleId === invoice.id,
                      )
                      const canCollect =
                        invoice.status !== 'voided' &&
                        invoice.status !== 'returned' &&
                        new Decimal(invoice.balanceDue).gt(0)

                      return (
                        <article className="customers-invoice" key={invoice.id}>
                          <div className="customers-invoice-heading">
                            <div>
                              <strong>{invoice.receiptCode}</strong>
                              <span>{new Date(invoice.createdAt).toLocaleString()}</span>
                            </div>
                            <div className="customers-invoice-total">
                              <strong>{money(invoice.balanceDue)}</strong>
                              <span>outstanding</span>
                            </div>
                          </div>
                          <dl className="customers-invoice-summary">
                            <dt>Receipt total</dt>
                            <dd>{money(invoice.totalPayable)}</dd>
                            <dt>Collected</dt>
                            <dd>{money(invoice.amountPaid)}</dd>
                            {invoice.refundedAmount && invoice.refundedAmount !== '0.00' && (
                              <>
                                <dt>Refunded</dt>
                                <dd>{money(invoice.refundedAmount)}</dd>
                              </>
                            )}
                          </dl>
                          <div className="customers-payment-history">
                            {payments.map((payment) => (
                              <span key={payment.id}>
                                Payment {money(payment.amount)} ·{' '}
                                {paymentMethodLabel(payment.method)}
                              </span>
                            ))}
                            {refunds.map((refund) => (
                              <span key={refund.id}>
                                Refund {money(refund.amount)} ·{' '}
                                {paymentMethodLabel(refund.method)}
                              </span>
                            ))}
                          </div>
                          {canCollect && (
                            <button
                              className="customers-secondary"
                              type="button"
                              disabled={isCollectingPayment}
                              onClick={() =>
                                startCollection(invoice.id, invoice.balanceDue)
                              }
                            >
                              Collect payment
                            </button>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
                {paymentSuccess && (
                  <p className="customers-success" role="status">{paymentSuccess}</p>
                )}
              </section>

              {paymentInvoiceId && (
                <form className="customers-card customers-payment-form" onSubmit={submitPayment}>
                  <h3>Record a payment</h3>
                  <p className="customers-muted">
                    {ledger.invoices.find((invoice) => invoice.id === paymentInvoiceId)
                      ?.receiptCode}
                  </p>
                  <div className="customers-payment-fields">
                    <label className="customers-label">
                      Amount received (₹)
                      <input
                        inputMode="decimal"
                        value={paymentAmount}
                        onChange={(event) => setPaymentAmount(event.target.value)}
                        required
                      />
                    </label>
                    <label className="customers-label">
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
                  </div>
                  {paymentError && (
                    <p className="customers-error" role="alert">{paymentError}</p>
                  )}
                  <div className="customers-payment-actions">
                    <button
                      type="submit"
                      className="customers-submit"
                      disabled={isCollectingPayment}
                    >
                      {isCollectingPayment ? 'Recording…' : 'Record payment'}
                    </button>
                    <button
                      type="button"
                      className="customers-secondary"
                      disabled={isCollectingPayment}
                      onClick={() => {
                        setPaymentInvoiceId('')
                        setPaymentError('')
                        setPaymentSuccess('')
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}

export default CustomersPage
