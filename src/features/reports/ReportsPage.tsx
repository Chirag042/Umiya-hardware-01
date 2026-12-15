import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getSalesReport } from '../../lib/salesReport'
import './reports.css'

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

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load sales report.'
}

function formatCurrency(value: string): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function ReportsPage() {
  const [startDate, setStartDate] = useState(firstOfMonth)
  const [endDate, setEndDate] = useState(today)
  const reportResult = useLiveQuery(async () => {
    try {
      return { report: await getSalesReport(startDate, endDate), error: '' }
    } catch (error) {
      return { report: undefined, error: getErrorMessage(error) }
    }
  }, [startDate, endDate])

  const report = reportResult?.report
  const error = reportResult?.error
  const cards = report
    ? [
        { label: 'Receipts', value: report.invoiceCount.toLocaleString('en-IN') },
        { label: 'Sales total', value: formatCurrency(report.salesTotal) },
        { label: 'Discounts', value: formatCurrency(report.discountTotal) },
        {
          label: 'Gross profit before returns',
          value: formatCurrency(report.grossProfitBeforeReturns),
        },
        { label: 'Payments collected', value: formatCurrency(report.collectionsTotal) },
        { label: 'Goods returned', value: formatCurrency(report.returnsTotal) },
        {
          label: 'Returned stock cost restored',
          value: formatCurrency(report.returnedStockCost),
        },
        { label: 'Refunds issued', value: formatCurrency(report.refundsTotal) },
        {
          label: 'Operating expenses',
          value: formatCurrency(report.operatingExpensesTotal),
        },
        {
          label: 'Gross profit after returns',
          value: formatCurrency(report.grossProfitAfterReturns),
        },
        {
          label: 'Net operating result',
          value: formatCurrency(report.netOperatingResult),
        },
        {
          label: 'Current outstanding',
          value: formatCurrency(report.currentOutstanding),
        },
      ]
    : []

  return (
    <section className="reports-page">
      <header className="reports-heading">
        <div>
          <p className="eyebrow">Business overview</p>
          <h2>Sales reports</h2>
          <p className="reports-description">
            Sales use receipt dates; payments, returns, and refunds use their
            recorded dates; expenses use expense dates. Net operating result
            subtracts recorded returns and operating expenses from gross profit,
            before taxes and other non-operating items. Outstanding is current.
          </p>
        </div>
      </header>

      <div className="reports-filters">
        <label>
          From
          <input
            aria-label="Report start date"
            type="date"
            value={startDate}
            max={endDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label>
          To
          <input
            aria-label="Report end date"
            type="date"
            value={endDate}
            min={startDate}
            max={today}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
      </div>

      {error && <p className="reports-error" role="alert">{error}</p>}
      {!report && !error && <p className="reports-empty">Loading report…</p>}
      {report && (
        <>
          <div className="reports-metrics">
            {cards.map((card) => (
              <article className="reports-metric" key={card.label}>
                <span>{card.label}</span>
                <strong>{card.value}</strong>
              </article>
            ))}
          </div>

          <section className="reports-card" aria-labelledby="top-products-heading">
            <div className="reports-card-heading">
              <div>
                <h3 id="top-products-heading">Top selling products</h3>
                <p>Ranked by receipt line sales before any later returns.</p>
              </div>
            </div>
            {report.topProducts.length === 0 ? (
              <p className="reports-empty">No sales in this date range.</p>
            ) : (
              <div className="reports-table-wrap">
                <table className="reports-table">
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">SKU</th>
                      <th scope="col">Quantity sold</th>
                      <th scope="col">Sales</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.topProducts.map((product) => (
                      <tr key={product.productId}>
                        <th scope="row">{product.name}</th>
                        <td>{product.sku || '—'}</td>
                        <td>{product.quantity}</td>
                        <td>{formatCurrency(product.salesAmount)}</td>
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

export default ReportsPage
