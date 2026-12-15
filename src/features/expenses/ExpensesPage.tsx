import { useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  getOperatingExpenses,
  recordOperatingExpense,
  sumOperatingExpenses,
} from '../../lib/operatingExpenseService'
import type { OperatingExpenseCategory } from '../../types/operatingExpense'
import type { PaymentMethod } from '../../types/sales'
import './expenses.css'

const categories: { value: OperatingExpenseCategory; label: string }[] = [
  { value: 'rent', label: 'Rent' },
  { value: 'utilities', label: 'Utilities' },
  { value: 'wages', label: 'Wages' },
  { value: 'transport', label: 'Transport' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'office_supplies', label: 'Office supplies' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'bank_charges', label: 'Bank charges' },
  { value: 'other', label: 'Other' },
]

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'other', label: 'Other' },
]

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

function categoryLabel(category: OperatingExpenseCategory): string {
  return categories.find((item) => item.value === category)?.label ?? category
}

function paymentLabel(method: PaymentMethod): string {
  return paymentMethods.find((item) => item.value === method)?.label ?? method
}

function ExpensesPage() {
  const [expenseDate, setExpenseDate] = useState(today)
  const [startDate, setStartDate] = useState(firstOfMonth)
  const [endDate, setEndDate] = useState(today)
  const [category, setCategory] = useState<OperatingExpenseCategory>('other')
  const [description, setDescription] = useState('')
  const [payee, setPayee] = useState('')
  const [amount, setAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [expenseId, setExpenseId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const submitLock = useRef(false)

  const query = useLiveQuery(async () => {
    try {
      const expenses = await getOperatingExpenses(startDate, endDate)
      return { expenses, total: sumOperatingExpenses(expenses), error: '' }
    } catch (failure) {
      return {
        expenses: [],
        total: '0.00',
        error: message(failure),
      }
    }
  }, [startDate, endDate])

  async function submitExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitLock.current) return

    submitLock.current = true
    setIsSaving(true)
    setError('')
    setSuccess('')

    try {
      const result = await recordOperatingExpense({
        id: expenseId,
        expenseDate,
        category,
        description,
        payee,
        amount,
        paymentMethod,
      })
      setSuccess(
        result.wasDuplicate
          ? 'This expense was already recorded.'
          : 'Operating expense recorded.',
      )
      setExpenseId(crypto.randomUUID())
      setDescription('')
      setPayee('')
      setAmount('')
    } catch (failure) {
      setError(message(failure))
    } finally {
      submitLock.current = false
      setIsSaving(false)
    }
  }

  return (
    <section className="expenses-page">
      <header className="expenses-heading">
        <div>
          <p className="eyebrow">Business costs</p>
          <h2>Operating expenses</h2>
          <p className="catalog-description">
            Record day-to-day costs separately from stock purchases and landed costs.
          </p>
        </div>
      </header>

      <div className="expenses-layout">
        <form className="expenses-card expenses-form" onSubmit={submitExpense}>
          <h3>Record an expense</h3>
          <label className="expenses-label">
            Date
            <input
              type="date"
              max={today}
              value={expenseDate}
              onChange={(event) => setExpenseDate(event.target.value)}
              required
            />
          </label>
          <label className="expenses-label">
            Category
            <select
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as OperatingExpenseCategory)
              }
            >
              {categories.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <label className="expenses-label">
            Description
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={200}
              required
            />
          </label>
          <label className="expenses-label">
            Payee (optional)
            <input
              value={payee}
              onChange={(event) => setPayee(event.target.value)}
              maxLength={150}
            />
          </label>
          <div className="expenses-form-row">
            <label className="expenses-label">
              Amount (₹)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </label>
            <label className="expenses-label">
              Paid by
              <select
                value={paymentMethod}
                onChange={(event) =>
                  setPaymentMethod(event.target.value as PaymentMethod)
                }
              >
                {paymentMethods.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </label>
          </div>
          {error && <p className="expenses-error" role="alert">{error}</p>}
          {success && <p className="expenses-success" role="status">{success}</p>}
          <button className="expenses-submit" type="submit" disabled={isSaving}>
            {isSaving ? 'Saving…' : 'Save expense'}
          </button>
        </form>

        <section className="expenses-card expenses-ledger">
          <div className="expenses-ledger-heading">
            <div>
              <h3>Expense ledger</h3>
              <p>Transactions recorded in the selected date range.</p>
            </div>
            <strong>{money(query?.total ?? '0.00')}</strong>
          </div>
          <div className="expenses-date-filters">
            <label className="expenses-label">
              From
              <input
                aria-label="Expense ledger start date"
                type="date"
                value={startDate}
                max={endDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </label>
            <label className="expenses-label">
              To
              <input
                aria-label="Expense ledger end date"
                type="date"
                value={endDate}
                min={startDate}
                max={today}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
          </div>
          {query?.error && (
            <p className="expenses-error" role="alert">{query.error}</p>
          )}
          {!query && <p className="expenses-muted">Loading expenses…</p>}
          {query && !query.error && query.expenses.length === 0 && (
            <p className="expenses-muted">No expenses in this date range.</p>
          )}
          {query && query.expenses.length > 0 && (
            <div className="expenses-table-wrap">
              <table className="expenses-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Expense</th>
                    <th scope="col">Paid by</th>
                    <th scope="col">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {query.expenses.map((expense) => (
                    <tr key={expense.id}>
                      <td>{expense.expenseDate}</td>
                      <td>
                        <strong>{expense.description}</strong>
                        <span>
                          {categoryLabel(expense.category)}
                          {expense.payee ? ` · ${expense.payee}` : ''}
                        </span>
                      </td>
                      <td>{paymentLabel(expense.paymentMethod)}</td>
                      <td>{money(expense.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <p className="expenses-note">
        Entries are kept in the ledger. Check the date and amount before saving;
        purchase freight and other landed costs belong in Purchases instead.
      </p>
    </section>
  )
}

export default ExpensesPage
