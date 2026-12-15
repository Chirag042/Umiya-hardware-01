import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getStockAlerts, type StockAlert } from '../../lib/stockAlertService'
import './stock-alerts.css'

function trimQuantity(value: string): string {
  return value.replace(/\.?0+$/, '')
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load stock alerts.'
}

function StockAlertsPage() {
  const [includeHealthy, setIncludeHealthy] = useState(false)
  const result = useLiveQuery(async () => {
    try {
      return { alerts: await getStockAlerts(includeHealthy), error: '' }
    } catch (failure) {
      return { alerts: undefined, error: message(failure) }
    }
  }, [includeHealthy])

  const alerts = result?.alerts
  const outCount = alerts?.filter((alert) => alert.status === 'out').length ?? 0
  const lowCount = alerts?.filter((alert) => alert.status === 'low').length ?? 0

  const statusLabel = (alert: StockAlert) =>
    alert.status === 'out'
      ? 'Out of stock'
      : alert.status === 'low'
        ? 'Below minimum'
        : 'Healthy'

  return (
    <section className="stock-alerts-page">
      <header className="stock-alerts-heading">
        <div>
          <p className="eyebrow">Inventory control</p>
          <h2>Stock alerts</h2>
          <p className="catalog-description">
            Active products are compared with recorded stock and their minimum stock level.
          </p>
        </div>
      </header>

      <div className="stock-alerts-summary">
        <article>
          <span>Out of stock</span>
          <strong>{outCount}</strong>
        </article>
        <article>
          <span>Below minimum</span>
          <strong>{lowCount}</strong>
        </article>
        <article>
          <span>Products checked</span>
          <strong>{alerts?.length ?? 0}</strong>
        </article>
      </div>

      <section className="stock-alerts-card">
        <div className="stock-alerts-card-heading">
          <div>
            <h3>Reorder list</h3>
            <p>Shortage is the quantity needed to reach the configured minimum.</p>
          </div>
          <label className="stock-alerts-toggle">
            <input
              type="checkbox"
              checked={includeHealthy}
              onChange={(event) => setIncludeHealthy(event.target.checked)}
            />
            <span>Include healthy stock</span>
          </label>
        </div>

        {result?.error && (
          <p className="stock-alerts-error" role="alert">{result.error}</p>
        )}
        {!alerts && !result?.error && (
          <p className="stock-alerts-empty">Loading stock alerts…</p>
        )}
        {alerts && alerts.length === 0 && (
          <p className="stock-alerts-empty">No stock alerts in this view.</p>
        )}
        {alerts && alerts.length > 0 && (
          <div className="stock-alerts-table-wrap">
            <table className="stock-alerts-table">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Status</th>
                  <th scope="col">On hand</th>
                  <th scope="col">Minimum</th>
                  <th scope="col">Shortage</th>
                  <th scope="col">Valuation</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map((alert) => (
                  <tr key={alert.productId}>
                    <th scope="row">
                      {alert.productName}
                      <span>{alert.sku || 'No SKU'}</span>
                    </th>
                    <td>
                      <span className={`stock-alert-status is-${alert.status}`}>
                        {statusLabel(alert)}
                      </span>
                    </td>
                    <td>{trimQuantity(alert.quantityOnHand)} {alert.stockUnit}</td>
                    <td>{trimQuantity(alert.minimumStockQuantity)} {alert.stockUnit}</td>
                    <td>
                      {alert.status === 'ok'
                        ? '—'
                        : `${trimQuantity(alert.shortage)} ${alert.stockUnit}`}
                    </td>
                    <td>{alert.valuationStatus === 'valued' ? 'Valued' : 'Unvalued'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}

export default StockAlertsPage
