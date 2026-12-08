import { useState, type FormEvent } from 'react'
import Decimal from 'decimal.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import {
  assignOpeningInventoryValue,
  getInventoryValuation,
  getLedgerQuantity,
} from '../../lib/inventoryValuationService'

const moneyPattern = /^\d+(?:\.\d{1,2})?$/

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function ValuationPage() {
  const products = useLiveQuery(
    () =>
      db.products
        .filter((product) => !product.isArchived)
        .toArray(),
    [],
  )

  const valuations = useLiveQuery(
    () => db.inventoryValuations.toArray(),
    [],
  )

  const [productId, setProductId] = useState('')
  const [openingValue, setOpeningValue] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const selectedProduct = (products ?? []).find(
    (product) => product.id === productId,
  )

  const selectedValuation = useLiveQuery(async () => {
    if (!productId) return undefined
    return getInventoryValuation(productId)
  }, [productId])

  const selectedQuantity = useLiveQuery(async () => {
    if (!productId) return '0.000000'
    return getLedgerQuantity(productId)
  }, [productId])

  async function assignValue(event: FormEvent<HTMLFormElement>) {
    // event.preventEvent?.()
    event.preventDefault()
    setError('')
    setSuccess('')

    if (!selectedProduct) {
      setError('Select a product.')
      return
    }

    const cleanValue = openingValue.trim()

    if (!moneyPattern.test(cleanValue)) {
      setError(
        'Opening inventory value must be an amount with up to 2 decimal places.',
      )
      return
    }

    const amount = new Decimal(cleanValue)

    if (!amount.isFinite() || amount.isNegative()) {
      setError('Opening inventory value cannot be negative.')
      return
    }

    setIsSaving(true)

    try {
      const state = await assignOpeningInventoryValue(
        selectedProduct.id,
        amount.toFixed(2),
      )

      setOpeningValue('')
      setSuccess(
        `Opening value saved. Average cost: ₹${new Decimal(state.inventoryValue)
          .div(state.quantityOnHand)
          .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
          .toFixed(6)} per ${selectedProduct.stockUnit}.`,
      )
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  function getValuationStatus(productId: string): string {
    const saved = (valuations ?? []).find(
      (valuation) => valuation.productId === productId,
    )

    if (saved?.status === 'valued') {
      return 'Valued'
    }

    return 'Unvalued'
  }

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Inventory</p>
          <h2>Inventory valuation</h2>
          <p className="catalog-description">
            Assign the known total value of existing test-stock quantities.
          </p>
        </div>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {success && (
        <p className="purchase-success" role="status">
          {success}
        </p>
      )}

      <form className="category-form" onSubmit={assignValue}>
        <h3>Assign opening value</h3>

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
                  {product.shopNameEn} — {getValuationStatus(product.id)}
                </option>
              ))}
            </select>
          </label>

          <label className="brand-label">
            Total opening inventory value (₹)
            <input
              inputMode="decimal"
              value={openingValue}
              onChange={(event) => setOpeningValue(event.target.value)}
              placeholder="Example: 400.00"
              disabled={isSaving}
              required
            />
          </label>
        </div>

        {selectedProduct && (
          <div className="manual-allocation">
            <span>
              Current quantity:{' '}
              <strong>
                {selectedQuantity ?? '0.000000'}{' '}
                {selectedProduct.stockUnit}
              </strong>
            </span>

            <span>
              Valuation status:{' '}
              <strong>
                {selectedValuation?.status === 'valued'
                  ? 'Valued'
                  : 'Unvalued'}
              </strong>
            </span>

            {selectedValuation?.status === 'valued' && (
              <span>
                Inventory value:{' '}
                <strong>₹{selectedValuation.inventoryValue}</strong>
              </span>
            )}
          </div>
        )}

        <div className="category-buttons">
          <button
            type="submit"
            disabled={
              isSaving ||
              !selectedProduct ||
              selectedValuation?.status === 'valued'
            }
          >
            {isSaving ? 'Saving...' : 'Assign opening value'}
          </button>
        </div>
      </form>

      <div className="category-list">
        <h3>Product valuation status</h3>

        {(products ?? []).length === 0 ? (
          <p className="category-empty">No active products found.</p>
        ) : (
          (products ?? []).map((product) => (
            <article className="category-row" key={product.id}>
              <div>
                <strong>{product.shopNameEn}</strong>
                <p className="type-category">
                  {getValuationStatus(product.id)}
                </p>
              </div>

              <button
                type="button"
                className="secondary-button"
                onClick={() => setProductId(product.id)}
              >
                Select
              </button>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default ValuationPage