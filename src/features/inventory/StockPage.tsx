import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Decimal from 'decimal.js'
import { db } from '../../lib/localDb'
import { getStockBalance, recordStockMovement } from '../../lib/stockLedger'
import type { StockMovementType } from '../../types/catalog'

type EntryType = 'opening' | 'adjustment' | 'damage'

function StockPage() {
  const products = useLiveQuery(
    () => db.products.orderBy('shopNameEn').filter((product) => !product.isArchived).toArray(),
    [],
  )

  const [productId, setProductId] = useState('')
  const [entryType, setEntryType] = useState<EntryType>('opening')
  const [direction, setDirection] = useState<'add' | 'remove'>('add')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const selectedProduct = products?.find((product) => product.id === productId)

  const balance = useLiveQuery(
    () => (productId ? getStockBalance(productId) : Promise.resolve('0')),
    [productId],
  )

  const movements = useLiveQuery(async () => {
    if (!productId) return []

    const records = await db.stockMovements
      .where('productId')
      .equals(productId)
      .toArray()

    return records.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
  }, [productId])

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')

    if (!selectedProduct) {
      setError('Select a product.')
      return
    }

    let amount: Decimal
    try {
      amount = new Decimal(quantity.trim())
    } catch {
      setError('Enter a valid quantity.')
      return
    }

    if (!amount.isFinite() || amount.lte(0)) {
      setError('Quantity must be greater than zero.')
      return
    }

    if (entryType !== 'opening' && !reason.trim()) {
      setError('Enter a reason for the adjustment or damage.')
      return
    }

    const removesStock = entryType === 'damage' || (
      entryType === 'adjustment' && direction === 'remove'
    )

    const movementType: StockMovementType = entryType
    const quantityDelta = `${removesStock ? '-' : ''}${amount.toFixed()}`

    setIsSaving(true)

    try {
      const result = await recordStockMovement({
        productId: selectedProduct.id,
        movementType,
        quantityDelta,
        unit: selectedProduct.stockUnit,
        reason: reason.trim() || undefined,
      })

      setSuccess(`Movement saved. New balance: ${result.balance} ${result.movement.unit}`)
      setQuantity('')
      setReason('')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save movement.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Inventory</p>
          <h2>Stock movements</h2>
          <p className="catalog-description">
            Stock is calculated from recorded movements, not edited on the product.
          </p>
        </div>
      </div>

      <form className="category-form" onSubmit={saveMovement}>
        <h3>Record stock</h3>

        <div className="type-fields">
          <label className="brand-label">
            Product
            <select
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value)
                setError('')
                setSuccess('')
              }}
              required
            >
              <option value="">Select product</option>
              {(products ?? []).map((product) => (
                <option key={product.id} value={product.id}>
                  {product.shopNameEn} ({product.sku || 'No SKU'})
                </option>
              ))}
            </select>
          </label>

          <label className="brand-label">
            Movement
            <select
              value={entryType}
              onChange={(event) => setEntryType(event.target.value as EntryType)}
            >
              <option value="opening">Opening stock</option>
              <option value="adjustment">Stock adjustment</option>
              <option value="damage">Damaged stock</option>
            </select>
          </label>

          {entryType === 'adjustment' && (
            <label className="brand-label">
              Adjustment direction
              <select
                value={direction}
                onChange={(event) => setDirection(event.target.value as 'add' | 'remove')}
              >
                <option value="add">Add stock</option>
                <option value="remove">Remove stock</option>
              </select>
            </label>
          )}

          <label className="brand-label">
            Quantity {selectedProduct ? `(${selectedProduct.stockUnit})` : ''}
            <input
              inputMode="decimal"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              placeholder="Example: 2.5"
              required
            />
          </label>

          {entryType !== 'opening' && (
            <label className="brand-label">
              Reason
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={200}
                placeholder="Required"
                required
              />
            </label>
          )}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="active-label" role="status">{success}</p>}

        <div className="category-buttons">
          <button type="submit" disabled={isSaving || !products?.length}>
            {isSaving ? 'Saving...' : 'Record movement'}
          </button>
        </div>
      </form>

      <div className="category-list">
        <h3>
          Current balance
          {selectedProduct && balance !== undefined
            ? `: ${balance} ${selectedProduct.stockUnit}`
            : ''}
        </h3>

        {!productId ? (
          <p className="category-empty">Select a product to see its movement history.</p>
        ) : movements === undefined ? (
          <p className="category-empty">Loading movements...</p>
        ) : movements.length === 0 ? (
          <p className="category-empty">No stock movements recorded yet.</p>
        ) : (
          movements.map((movement) => (
            <article className="category-row" key={movement.id}>
              <div>
                <strong>{movement.movementType.replace('_', ' ')}</strong>
                <p className="type-category">
                  {movement.quantityDelta} {movement.unit}
                  {movement.reason ? ` · ${movement.reason}` : ''}
                </p>
              </div>
              <span className="category-count">
                {new Date(movement.occurredAt).toLocaleString()}
              </span>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default StockPage