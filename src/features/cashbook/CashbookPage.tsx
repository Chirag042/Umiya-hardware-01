import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getCashbook } from '../../lib/cashbookService'
import type { CashbookEntry } from '../../lib/cashbookService'
import './cashbook.css'

function localDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const today = localDateString(new Date())
const firstOfMonth = localDateString(
  new Date(new Date().getFullYear(), new Date().getMonth(), 1),
)

const categoryLabels: Record<CashbookEntry['category'], string> = {
  sale_payment: 'Sale received',
  supplier_payment: 'Supplier paid',
  operating_expense: 'Operating expense',
  customer_refund: 'Customer refund',
}

const methodLabels: Record<CashbookEntry['method'], string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  other: 'Other',
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load the cashbook.'
}

function money(value: string): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function CashbookPage() {
  const [startDate, setStartDate] = useState(firstOfMonth)
  const [endDate, setEndDate] = useState(today)
  const result = useLiveQuery(async () => {
    try {
      return { data: await getCashbook(startDate, endDate), error: '' }
    } catch (failure) {
      return { data: undefined, error: message(failure) }
    }
  }, [startDate, endDate])

  const cashbook = result?.data

  return (
    <section className="cashbook-page">
      <header className="cashbook-heading">
        <div>
          <p className="eyebrow">Money movement</p>
          <h2>Cashbook</h2>
          <p className="cashbook-description">
            Recorded receipts, supplier payments, operating expenses, and refunds.
            Net movement is not an account balance; no opening balance is recorded.
          </p>
        </div>
      </header>

      <div className="cashbook-filters">
        <label>
          From
          <input
            aria-label="Cashbook start date"
            type="date"
            value={startDate}
            max={endDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label>
          To
          <input
            aria-label="Cashbook end date"
            type="date"
            value={endDate}
            min={startDate}
            max={today}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
      </div>

      {result?.error && (
        <p className="cashbook-error" role="alert">{result.error}</p>
      )}
      {!cashbook && !result?.error && (
        <p className="cashbook-empty">Loading cashbook…</p>
      )}
      {cashbook && (
        <>
          <div className="cashbook-summary">
            <article>
              <span>Money received</span>
              <strong>{money(cashbook.totalReceived)}</strong>
            </article>
            <article>
              <span>Money paid</span>
              <strong>{money(cashbook.totalPaid)}</strong>
            </article>
            <article>
              <span>Net movement</span>
              <strong className={Number(cashbook.netMovement) < 0 ? 'is-negative' : ''}>
                {money(cashbook.netMovement)}
              </strong>
            </article>
            <article>
              <span>Transactions</span>
              <strong>{cashbook.transactionCount.toLocaleString('en-IN')}</strong>
            </article>
          </div>

          <section className="cashbook-card" aria-labelledby="cashbook-ledger-heading">
            <div className="cashbook-card-heading">
              <div>
                <h3 id="cashbook-ledger-heading">Transactions</h3>
                <p>Transactions are shown by the date money moved or was recorded.</p>
              </div>
            </div>
            {cashbook.entries.length === 0 ? (
              <p className="cashbook-empty">No cashbook transactions in this date range.</p>
            ) : (
              <div className="cashbook-table-wrap">
                <table className="cashbook-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Transaction</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Method</th>
                      <th scope="col">Received</th>
                      <th scope="col">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashbook.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{entry.date}</td>
                        <td>{categoryLabels[entry.category]}<span>{entry.description}</span></td>
                        <td>{entry.reference}</td>
                        <td>{methodLabels[entry.method]}</td>
                        <td className="cashbook-in">
                          {entry.direction === 'in' ? money(entry.amount) : '—'}
                        </td>
                        <td className="cashbook-out">
                          {entry.direction === 'out' ? money(entry.amount) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}

export default CashbookPage
