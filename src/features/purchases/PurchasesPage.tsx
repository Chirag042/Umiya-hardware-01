import { useState, type FormEvent } from 'react'
import Decimal from 'decimal.js'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../lib/localDb'
import { allocatePurchaseExpense } from '../../lib/expenseAllocation'
import { postPurchase } from '../../lib/purchaseService'
import type { ExpenseAllocationMethod } from '../../types/purchase'
import './purchases.css'

type SupportedAllocationMethod = ExpenseAllocationMethod

interface PurchaseLineDraft {
  id: string
  productId: string
  quantityPurchaseUnit: string
  unitPriceExcludingTax: string
  purchaseTaxAmount: string
  recoverableTaxAmount: string
}

interface PurchaseExpenseDraft {
  id: string
  description: string
  amount: string
  allocationMethod: SupportedAllocationMethod
  manualAmountsByLine: Record<string, string>
}

const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const ratePattern = /^\d+(?:\.\d{1,4})?$/

const allocationOptions: {
  value: SupportedAllocationMethod
  label: string
}[] = [
  { value: 'purchase_value', label: 'By purchase value' },
  { value: 'quantity', label: 'By quantity' },
  { value: 'weight', label: 'By weight (kg)' },
  { value: 'volume', label: 'By volume (L)' },
  { value: 'equal', label: 'Equally per line' },
  { value: 'manual', label: 'Manual per line' },
]

function newLine(): PurchaseLineDraft {
  return {
    id: crypto.randomUUID(),
    productId: '',
    quantityPurchaseUnit: '',
    unitPriceExcludingTax: '',
    purchaseTaxAmount: '0',
    recoverableTaxAmount: '0',
  }
}

function newExpense(): PurchaseExpenseDraft {
  return {
    id: crypto.randomUUID(),
    description: '',
    amount: '',
    allocationMethod: 'purchase_value',
    manualAmountsByLine: {},
  }
}

function localDate(): string {
  const now = new Date()
  const offsetMs = now.getTimezoneOffset() * 60_000
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10)
}

function asDecimal(value: string, pattern: RegExp): Decimal | undefined {
  const clean = value.trim()
  if (!pattern.test(clean)) return undefined

  try {
    const decimal = new Decimal(clean)
    return decimal.isFinite() ? decimal : undefined
  } catch {
    return undefined
  }
}

function moneyText(value: Decimal): string {
  return `₹${value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)}`
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function PurchasesPage() {
  const products = useLiveQuery(
    () => db.products.filter((product) => !product.isArchived).toArray(),
    [],
  )

  const suppliers = useLiveQuery(
    () => db.suppliers.orderBy('name').toArray(),
    [],
  )

  const recentPurchases = useLiveQuery(
    () => db.purchases.orderBy('purchaseDate').reverse().limit(10).toArray(),
    [],
  )

  const savedPurchaseLines = useLiveQuery(
    () => db.purchaseLines.toArray(),
    [],
  )

  const [supplierName, setSupplierName] = useState('')
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(localDate())
  const [lines, setLines] = useState<PurchaseLineDraft[]>([newLine()])
  const [expenses, setExpenses] = useState<PurchaseExpenseDraft[]>([])
  const [purchaseId, setPurchaseId] = useState(() => crypto.randomUUID())
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const activeProducts = products ?? []

  function updateLine<K extends keyof PurchaseLineDraft>(
    lineId: string,
    field: K,
    value: PurchaseLineDraft[K],
  ) {
    setLines((current) =>
      current.map((line) =>
        line.id === lineId ? { ...line, [field]: value } : line,
      ),
    )
    setError('')
    setSuccess('')
  }

  function updateExpense<K extends keyof PurchaseExpenseDraft>(
    expenseId: string,
    field: K,
    value: PurchaseExpenseDraft[K],
  ) {
    setExpenses((current) =>
      current.map((expense) =>
        expense.id === expenseId ? { ...expense, [field]: value } : expense,
      ),
    )
    setError('')
    setSuccess('')
  }

  function updateManualAllocation(
    expenseId: string,
    lineId: string,
    value: string,
  ) {
    setExpenses((current) =>
      current.map((expense) =>
        expense.id === expenseId
          ? {
              ...expense,
              manualAmountsByLine: {
                ...expense.manualAmountsByLine,
                [lineId]: value,
              },
            }
          : expense,
      ),
    )
    setError('')
    setSuccess('')
  }

  function getProduct(productId: string) {
    return activeProducts.find((product) => product.id === productId)
  }

  function getLineValues(line: PurchaseLineDraft) {
    const product = getProduct(line.productId)
    const quantity = asDecimal(line.quantityPurchaseUnit, quantityPattern)
    const unitPrice = asDecimal(line.unitPriceExcludingTax, ratePattern)
    const tax = asDecimal(line.purchaseTaxAmount, moneyPattern)
    const recoverableTax = asDecimal(line.recoverableTaxAmount, moneyPattern)

    const lineValue =
      quantity && unitPrice
        ? quantity.times(unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        : new Decimal(0)

    const stockQuantity =
      product && quantity
        ? quantity
            .times(product.purchaseToStockFactor)
            .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        : new Decimal(0)

    const weightPerPurchaseUnit = product?.weightPerPurchaseUnitKg
      ? asDecimal(product.weightPerPurchaseUnitKg, quantityPattern)
      : undefined
    const volumePerPurchaseUnit = product?.volumePerPurchaseUnitL
      ? asDecimal(product.volumePerPurchaseUnitL, quantityPattern)
      : undefined

    return {
      product,
      lineValue,
      stockQuantity,
      weightBasis:
        quantity && weightPerPurchaseUnit
          ? quantity.times(weightPerPurchaseUnit).toFixed(12)
          : undefined,
      volumeBasis:
        quantity && volumePerPurchaseUnit
          ? quantity.times(volumePerPurchaseUnit).toFixed(12)
          : undefined,
      tax: tax ?? new Decimal(0),
      recoverableTax: recoverableTax ?? new Decimal(0),
    }
  }

  function previewExpense(expense: PurchaseExpenseDraft) {
    const amount = asDecimal(expense.amount, moneyPattern)

    if (!amount || amount.lte(0)) {
      return { allocations: [], error: '' }
    }

    const completeLines = lines.filter((line) => line.productId)

    if (completeLines.length === 0) {
      return { allocations: [], error: 'Add a product line first.' }
    }

    try {
      const allocationInputs = completeLines.map((line) => {
        const values = getLineValues(line)

        return {
          lineId: line.id,
          purchaseValue: values.lineValue.toFixed(2),
          quantity: values.stockQuantity.toFixed(6),
          weight: values.weightBasis,
          volume: values.volumeBasis,
          manualAmount: expense.manualAmountsByLine[line.id] ?? '0',
        }
      })

      return {
        allocations: allocatePurchaseExpense(
          expense.amount,
          expense.allocationMethod,
          allocationInputs,
        ),
        error: '',
      }
    } catch (previewError) {
      return {
        allocations: [],
        error: getErrorMessage(previewError),
      }
    }
  }

  function lineAllocatedExpense(lineId: string): Decimal {
    return expenses.reduce((total, expense) => {
      const preview = previewExpense(expense)
      const allocation = preview.allocations.find((item) => item.lineId === lineId)

      return allocation
        ? total.plus(allocation.allocatedAmount)
        : total
    }, new Decimal(0))
  }

  function lineLandedCost(line: PurchaseLineDraft): Decimal {
    const values = getLineValues(line)
    const nonRecoverableTax = Decimal.max(
      values.tax.minus(values.recoverableTax),
      0,
    )

    return values.lineValue
      .plus(nonRecoverableTax)
      .plus(lineAllocatedExpense(line.id))
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }

  const purchaseLandedCost = lines.reduce(
    (total, line) => total.plus(lineLandedCost(line)),
    new Decimal(0),
  )

  async function savePurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')

    if (!supplierName.trim()) {
      setError('Enter the supplier name.')
      return
    }

    if (!purchaseDate) {
      setError('Choose the purchase date.')
      return
    }

    if (lines.length === 0 || lines.some((line) => !line.productId)) {
      setError('Select a product for every purchase line.')
      return
    }

    for (const [index, line] of lines.entries()) {
      if (!asDecimal(line.quantityPurchaseUnit, quantityPattern)?.gt(0)) {
        setError(`Line ${index + 1}: quantity must be greater than zero.`)
        return
      }

      if (!asDecimal(line.unitPriceExcludingTax, ratePattern)) {
        setError(`Line ${index + 1}: enter a valid unit price.`)
        return
      }

      if (!asDecimal(line.purchaseTaxAmount, moneyPattern)) {
        setError(`Line ${index + 1}: enter a valid purchase tax amount.`)
        return
      }

      if (!asDecimal(line.recoverableTaxAmount, moneyPattern)) {
        setError(`Line ${index + 1}: enter a valid recoverable tax amount.`)
        return
      }
    }

    if (expenses.some((expense) => !expense.description.trim())) {
      setError('Enter a description for every additional expense.')
      return
    }

    if (expenses.some((expense) => !asDecimal(expense.amount, moneyPattern)?.gt(0))) {
      setError('Every additional expense must be greater than zero.')
      return
    }

    const invalidPreview = expenses.find((expense) => previewExpense(expense).error)
    if (invalidPreview) {
      setError(previewExpense(invalidPreview).error)
      return
    }

    setIsSaving(true)

    try {
      const result = await postPurchase({
        id: purchaseId,
        supplierName: supplierName.trim(),
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
        purchaseDate,
        lines: lines.map((line) => ({
          id: line.id,
          productId: line.productId,
          quantityPurchaseUnit: line.quantityPurchaseUnit.trim(),
          unitPriceExcludingTax: line.unitPriceExcludingTax.trim(),
          purchaseTaxAmount: line.purchaseTaxAmount.trim(),
          recoverableTaxAmount: line.recoverableTaxAmount.trim(),
        })),
        expenses: expenses.map((expense) => ({
          id: expense.id,
          description: expense.description.trim(),
          amount: expense.amount.trim(),
          allocationMethod: expense.allocationMethod,
          manualAmountsByLine: expense.manualAmountsByLine,
        })),
      })

      setSuccess(
        `Purchase recorded with ${result.purchaseLines.length} product line(s). Stock movements were added.`,
      )
      setPurchaseId(crypto.randomUUID())
      setSupplierName('')
      setSupplierInvoiceNumber('')
      setPurchaseDate(localDate())
      setLines([newLine()])
      setExpenses([])
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  const historyLines = savedPurchaseLines ?? []

  return (
    <section className="purchase-page">
      <header className="purchase-heading">
        <div>
          <p className="eyebrow">Purchases</p>
          <h2>Record purchase</h2>
          <p className="catalog-description">
            Add supplier invoice lines and allocate extra costs to inventory.
          </p>
        </div>
      </header>

      <p className="purchase-disclaimer">
        Local development workflow only. Tax amounts are entered manually; this screen
        does not create or validate a GST tax invoice. Confirm tax treatment with your
        accountant.
      </p>

      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="purchase-success" role="status">{success}</p>}

      <form className="purchase-form" onSubmit={savePurchase}>
        <section className="purchase-card">
          <h3>Supplier invoice</h3>

          <div className="purchase-grid">
            <label className="purchase-label">
              Supplier name *
              <input
                value={supplierName}
                onChange={(event) => setSupplierName(event.target.value)}
                list="purchase-supplier-accounts"
                maxLength={150}
                required
              />
              <datalist id="purchase-supplier-accounts">
                {(suppliers ?? []).map((supplier) => (
                  <option key={supplier.id} value={supplier.name} />
                ))}
              </datalist>
            </label>

            <label className="purchase-label">
              Supplier invoice number
              <input
                value={supplierInvoiceNumber}
                onChange={(event) => setSupplierInvoiceNumber(event.target.value)}
                maxLength={100}
              />
            </label>

            <label className="purchase-label">
              Purchase date *
              <input
                type="date"
                value={purchaseDate}
                onChange={(event) => setPurchaseDate(event.target.value)}
                required
              />
            </label>
          </div>
        </section>

        <section className="purchase-card">
          <div className="purchase-section-heading">
            <h3>Products</h3>
            <button
              type="button"
              className="purchase-secondary"
              onClick={() => setLines((current) => [...current, newLine()])}
              disabled={isSaving}
            >
              Add product line
            </button>
          </div>

          {activeProducts.length === 0 && (
            <p className="category-empty">
              Add an active product in the Products catalogue before recording a purchase.
            </p>
          )}

          {lines.map((line, index) => {
            const product = getProduct(line.productId)
            const values = getLineValues(line)

            return (
              <article className="purchase-line" key={line.id}>
                <div className="purchase-section-heading">
                  <h4>Line {index + 1}</h4>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      className="purchase-remove"
                      onClick={() => {
                        setLines((current) =>
                          current.filter((item) => item.id !== line.id),
                        )
                        setExpenses((current) =>
                          current.map((expense) => {
                            const {
                              [line.id]: _removed,
                              ...manualAmountsByLine
                            } = expense.manualAmountsByLine

                            return { ...expense, manualAmountsByLine }
                          }),
                        )
                      }}
                      disabled={isSaving}
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="purchase-grid">
                  <label className="purchase-label purchase-span-two">
                    Product *
                    <select
                      value={line.productId}
                      onChange={(event) =>
                        updateLine(line.id, 'productId', event.target.value)
                      }
                      required
                    >
                      <option value="">Select product</option>
                      {activeProducts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.shopNameEn} — {item.sku || 'No SKU'}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="purchase-label">
                    Quantity ({product?.purchaseUnit ?? 'purchase unit'}) *
                    <input
                      inputMode="decimal"
                      value={line.quantityPurchaseUnit}
                      onChange={(event) =>
                        updateLine(line.id, 'quantityPurchaseUnit', event.target.value)
                      }
                      placeholder="Example: 2"
                      required
                    />
                  </label>

                  <label className="purchase-label">
                    Unit price before tax (₹) *
                    <input
                      inputMode="decimal"
                      value={line.unitPriceExcludingTax}
                      onChange={(event) =>
                        updateLine(line.id, 'unitPriceExcludingTax', event.target.value)
                      }
                      placeholder="Example: 125.00"
                      required
                    />
                  </label>

                  <label className="purchase-label">
                    Purchase tax amount (₹)
                    <input
                      inputMode="decimal"
                      value={line.purchaseTaxAmount}
                      onChange={(event) =>
                        updateLine(line.id, 'purchaseTaxAmount', event.target.value)
                      }
                    />
                  </label>

                  <label className="purchase-label">
                    Recoverable tax amount (₹)
                    <input
                      inputMode="decimal"
                      value={line.recoverableTaxAmount}
                      onChange={(event) =>
                        updateLine(line.id, 'recoverableTaxAmount', event.target.value)
                      }
                    />
                  </label>
                </div>

                <div className="purchase-line-summary">
                  <span>
                    Purchase value: <strong>{moneyText(values.lineValue)}</strong>
                  </span>
                  <span>
                    Converted quantity:{' '}
                    <strong>
                      {values.stockQuantity.toFixed(6)} {product?.stockUnit ?? ''}
                    </strong>
                  </span>
                  <span>
                    Landed cost preview: <strong>{moneyText(lineLandedCost(line))}</strong>
                  </span>
                </div>
              </article>
            )
          })}
        </section>

        <section className="purchase-card">
          <div className="purchase-section-heading">
            <div>
              <h3>Additional expenses</h3>
              <p className="purchase-help">
                Recoverable tax is excluded from landed cost. Weight and volume use
                each product’s configured kilograms or litres per purchase unit.
              </p>
            </div>
            <button
              type="button"
              className="purchase-secondary"
              onClick={() => setExpenses((current) => [...current, newExpense()])}
              disabled={isSaving || lines.length === 0}
            >
              Add expense
            </button>
          </div>

          {expenses.length === 0 && (
            <p className="category-empty">No additional expenses added.</p>
          )}

          {expenses.map((expense, index) => {
            const preview = previewExpense(expense)

            return (
              <article className="purchase-line" key={expense.id}>
                <div className="purchase-section-heading">
                  <h4>Expense {index + 1}</h4>
                  <button
                    type="button"
                    className="purchase-remove"
                    onClick={() =>
                      setExpenses((current) =>
                        current.filter((item) => item.id !== expense.id),
                      )
                    }
                    disabled={isSaving}
                  >
                    Remove
                  </button>
                </div>

                <div className="purchase-grid">
                  <label className="purchase-label">
                    Description *
                    <input
                      value={expense.description}
                      onChange={(event) =>
                        updateExpense(expense.id, 'description', event.target.value)
                      }
                      placeholder="Transportation, loading..."
                      maxLength={150}
                      required
                    />
                  </label>

                  <label className="purchase-label">
                    Amount (₹) *
                    <input
                      inputMode="decimal"
                      value={expense.amount}
                      onChange={(event) =>
                        updateExpense(expense.id, 'amount', event.target.value)
                      }
                      placeholder="Example: 1600.00"
                      required
                    />
                  </label>

                  <label className="purchase-label">
                    Allocation method *
                    <select
                      value={expense.allocationMethod}
                      onChange={(event) =>
                        updateExpense(
                          expense.id,
                          'allocationMethod',
                          event.target.value as SupportedAllocationMethod,
                        )
                      }
                    >
                      {allocationOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {expense.allocationMethod === 'manual' && (
                  <div className="manual-allocation">
                    <strong>Enter this expense’s share for each product line.</strong>
                    {lines.map((line, lineIndex) => (
                      <label className="purchase-label" key={line.id}>
                        Line {lineIndex + 1}
                        <input
                          inputMode="decimal"
                          value={expense.manualAmountsByLine[line.id] ?? ''}
                          onChange={(event) =>
                            updateManualAllocation(
                              expense.id,
                              line.id,
                              event.target.value,
                            )
                          }
                          placeholder="0.00"
                        />
                      </label>
                    ))}
                  </div>
                )}

                {preview.error && (
                  <p className="purchase-preview-error" role="status">
                    Allocation preview: {preview.error}
                  </p>
                )}

                {preview.allocations.length > 0 && (
                  <div className="allocation-preview">
                    <strong>Allocation preview</strong>
                    {preview.allocations.map((allocation) => {
                      const lineIndex = lines.findIndex(
                        (line) => line.id === allocation.lineId,
                      )
                      const product = getProduct(lines[lineIndex]?.productId ?? '')

                      return (
                        <span key={allocation.lineId}>
                          Line {lineIndex + 1}{product ? ` — ${product.shopNameEn}` : ''}:{' '}
                          {moneyText(new Decimal(allocation.allocatedAmount))}
                        </span>
                      )
                    })}
                  </div>
                )}
              </article>
            )
          })}
        </section>

        <section className="purchase-total">
          <span>Estimated inventory landed cost</span>
          <strong>{moneyText(purchaseLandedCost)}</strong>
          <small>
            This excludes recoverable tax and includes valid expense allocations.
          </small>
        </section>

        <div className="purchase-actions">
          <button type="submit" disabled={isSaving || activeProducts.length === 0}>
            {isSaving ? 'Posting purchase...' : 'Post purchase and update stock'}
          </button>
        </div>
      </form>

      <section className="purchase-card">
        <h3>Recent purchases</h3>

        {!recentPurchases || !savedPurchaseLines ? (
          <p className="category-empty">Loading purchase history...</p>
        ) : recentPurchases.length === 0 ? (
          <p className="category-empty">No purchases recorded yet.</p>
        ) : (
          <div className="purchase-history">
            {recentPurchases.map((purchase) => {
              const purchaseLines = historyLines.filter(
                (line) => line.purchaseId === purchase.id,
              )
              const landedTotal = purchaseLines.reduce(
                (total, line) => total.plus(line.landedCostTotal),
                new Decimal(0),
              )

              return (
                <article className="purchase-history-row" key={purchase.id}>
                  <div>
                    <strong>{purchase.supplierName}</strong>
                    <span>
                      {purchase.supplierInvoiceNumber || 'No supplier invoice number'}
                    </span>
                  </div>
                  <span>{purchase.purchaseDate}</span>
                  <strong>{moneyText(landedTotal)}</strong>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </section>
  )
}

export default PurchasesPage