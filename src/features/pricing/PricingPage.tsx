import { useState, type FormEvent } from 'react'
import Decimal from 'decimal.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import {
  applyMinimumSellingPrice,
  calculateSellingPrice,
} from '../../lib/pricing'
import { getInventoryValuation } from '../../lib/inventoryValuationService'
import type { Product } from '../../types/catalog'
import type {
  ProductPricingPolicy,
  PricingTargetKind,
} from '../../types/pricing'
import './pricing.css'

interface PricingEditorProps {
  product: Product
  savedPolicy?: ProductPricingPolicy
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function PricingEditor({ product, savedPolicy }: PricingEditorProps) {
  const [targetKind, setTargetKind] = useState<PricingTargetKind>(
    savedPolicy?.targetKind ?? 'gross_margin',
  )
  const [targetValue, setTargetValue] = useState(
    savedPolicy?.targetValue ?? '20',
  )
  const [minimumPrice, setMinimumPrice] = useState(
    savedPolicy?.minimumSellingPrice ?? '',
  )
  const [manualPrice, setManualPrice] = useState(
    savedPolicy?.manualSellingPrice ?? '',
  )
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const valuation = useLiveQuery(
    () => getInventoryValuation(product.id),
    [product.id],
  )

  const averageCost =
    valuation?.status === 'valued'
      ? (() => {
          const quantity = new Decimal(valuation.quantityOnHand)
          if (quantity.isZero()) return null
          return new Decimal(valuation.inventoryValue)
            .div(quantity)
            .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
            .toFixed(6)
        })()
      : null

  let recommendation:
    | ReturnType<typeof calculateSellingPrice>
    | undefined
  let calculationError = ''

  if (averageCost !== null) {
    try {
      recommendation = calculateSellingPrice(averageCost, {
        kind: targetKind,
        value: targetValue,
      })
    } catch (calculationFailure) {
      calculationError = getErrorMessage(calculationFailure)
    }
  }

  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')

    try {
      // Validate the target even when this product has no valued stock yet.
      calculateSellingPrice('0.00', {
        kind: targetKind,
        value: targetValue.trim(),
      })

      const cleanMinimum = minimumPrice.trim()
      if (cleanMinimum) {
        applyMinimumSellingPrice(cleanMinimum, '0.00')
      }

      const cleanManual = manualPrice.trim()
      if (cleanManual) {
        const enteredPrice = applyMinimumSellingPrice(cleanManual, '0.00')

        if (new Decimal(enteredPrice).lte(0)) {
          throw new Error('Manual selling price must be greater than zero.')
        }

        if (cleanMinimum) {
          const protectedPrice = applyMinimumSellingPrice(
            enteredPrice,
            cleanMinimum,
          )

          if (!new Decimal(protectedPrice).equals(enteredPrice)) {
            throw new Error('Manual selling price cannot be below the minimum price.')
          }
        }
      }

      setIsSaving(true)

      const policy: ProductPricingPolicy = {
        productId: product.id,
        targetKind,
        targetValue: targetValue.trim(),
        minimumSellingPrice: cleanMinimum || undefined,
        manualSellingPrice: cleanManual || undefined,
        updatedAt: new Date().toISOString(),
      }

      await db.transaction(
        'rw',
        [db.products, db.pricingPolicies],
        async () => {
          const currentProduct = await db.products.get(product.id)

          if (!currentProduct || currentProduct.isArchived) {
            throw new Error('This product is unavailable or archived.')
          }

          await db.pricingPolicies.put(policy)
        },
      )

      setSuccess('Pricing policy saved.')
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  const effectivePrice =
    manualPrice.trim() ||
    (recommendation?.recommendedPrice ?? '')

  return (
    <form className="pricing-card" onSubmit={savePolicy}>
      <div>
        <p className="eyebrow">Product pricing</p>
        <h3>{product.shopNameEn}</h3>
        <p className="pricing-meta">
          {product.sku || 'No SKU'} · {product.stockUnit}
        </p>
      </div>

      <div className="pricing-fields">
        <label className="brand-label">
          Profit target
          <select
            value={targetKind}
            onChange={(event) =>
              setTargetKind(event.target.value as PricingTargetKind)
            }
          >
            <option value="gross_margin">Gross margin (%)</option>
            <option value="fixed_profit">Fixed profit amount (₹)</option>
          </select>
        </label>

        <label className="brand-label">
          {targetKind === 'gross_margin' ? 'Target margin (%)' : 'Profit amount (₹)'}
          <input
            inputMode="decimal"
            value={targetValue}
            onChange={(event) => setTargetValue(event.target.value)}
            required
          />
        </label>

        <label className="brand-label">
          Minimum selling price before tax (₹)
          <input
            inputMode="decimal"
            value={minimumPrice}
            onChange={(event) => setMinimumPrice(event.target.value)}
            placeholder="Optional"
          />
        </label>

        <label className="brand-label">
          Manual selling price before tax (₹)
          <input
            inputMode="decimal"
            value={manualPrice}
            onChange={(event) => setManualPrice(event.target.value)}
            placeholder="Leave blank to use recommendation"
          />
        </label>
      </div>

      <div className="pricing-summary">
        {valuation === undefined ? (
          <span>Loading stock valuation…</span>
        ) : valuation.status === 'unvalued' ? (
          <span>
            Stock cost is unvalued. Assign an opening value before using a
            cost-based recommendation.
          </span>
        ) : averageCost === null ? (
          <span>
            No stock is currently on hand, so an average-cost recommendation
            isn’t available yet.
          </span>
        ) : calculationError ? (
          <span className="form-error">{calculationError}</span>
        ) : recommendation ? (
          <>
            <span>
              Weighted-average cost: <strong>₹{averageCost}</strong> per{' '}
              {product.stockUnit}
            </span>
            <span>
              Recommended price before tax:{' '}
              <strong>₹{recommendation.recommendedPrice}</strong>
            </span>
            <span>
              Expected gross profit at recommendation:{' '}
              <strong>₹{recommendation.expectedGrossProfit}</strong>
            </span>
            <span>
              Effective price: <strong>{effectivePrice ? `₹${effectivePrice}` : '—'}</strong>
              {manualPrice.trim() ? ' (manual)' : ' (recommended)'}
            </span>
          </>
        ) : null}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="purchase-success" role="status">{success}</p>}

      <div className="category-buttons">
        <button type="submit" disabled={isSaving}>
          {isSaving ? 'Saving…' : 'Save pricing policy'}
        </button>
      </div>
    </form>
  )
}

function PricingPage() {
  const products = useLiveQuery(
    () =>
      db.products
        .orderBy('shopNameEn')
        .filter((product) => !product.isArchived)
        .toArray(),
    [],
  )

  const policies = useLiveQuery(() => db.pricingPolicies.toArray(), [])
  const [productId, setProductId] = useState('')

  const activeProducts = products ?? []
  const selectedProduct = activeProducts.find(
    (product) => product.id === productId,
  )
  const selectedPolicy = policies?.find(
    (policy) => policy.productId === productId,
  )

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h2>Pricing policies</h2>
          <p className="catalog-description">
            Set gross-margin or fixed-profit targets and an optional price floor.
            Prices here are before tax.
          </p>
        </div>
      </div>

      <div className="category-form">
        <label className="brand-label">
          Select product
          <select
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
          >
            <option value="">Choose a product</option>
            {activeProducts.map((product) => (
              <option key={product.id} value={product.id}>
                {product.shopNameEn} {product.sku ? `— ${product.sku}` : ''}
              </option>
            ))}
          </select>
        </label>

        {activeProducts.length === 0 && (
          <p className="category-empty">Add an active product first.</p>
        )}
      </div>

      {selectedProduct && (
        <PricingEditor
          key={selectedProduct.id}
          product={selectedProduct}
          savedPolicy={selectedPolicy}
        />
      )}

      <p className="pricing-disclaimer">
        This saves a local pricing policy only. It does not update a bill or
        establish GST treatment. Billing must recheck the minimum price when a
        sale is finalized.
      </p>
    </section>
  )
}

export default PricingPage