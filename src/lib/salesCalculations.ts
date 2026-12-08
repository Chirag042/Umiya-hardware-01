import Decimal from 'decimal.js'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const costPattern = /^\d+(?:\.\d{1,6})?$/

export type Discount =
  | { kind: 'none' }
  | { kind: 'percentage'; value: string }
  | { kind: 'fixed'; value: string }

export interface SaleLineInput {
  id: string
  quantity: string
  unitPrice: string
  /** Null means inventory cost is unknown; profit must then remain unavailable. */
  unitCost: string | null
  minimumUnitPrice?: string
  discount: Discount
}

export interface SaleLineCalculation {
  id: string
  quantity: string
  unitPrice: string
  grossAmount: string
  lineDiscount: string
  invoiceDiscountShare: string
  netAmount: string
  costOfGoods: string | null
  grossProfit: string | null
}

export interface SaleCalculation {
  lines: SaleLineCalculation[]
  subtotalBeforeDiscounts: string
  lineDiscountTotal: string
  subtotalAfterLineDiscounts: string
  invoiceDiscountTotal: string
  totalPayable: string
  amountPaid: string
  balanceDue: string
  costOfGoods: string | null
  grossProfit: string | null
  grossMarginPercent: string | null
}

function parseAmount(
  value: string,
  pattern: RegExp,
  fieldName: string,
  allowZero: boolean,
): Decimal {
  const clean = value.trim()

  if (!pattern.test(clean)) {
    throw new Error(`${fieldName} has an invalid number format.`)
  }

  const parsed = new Amount(clean)

  if (!parsed.isFinite() || (allowZero ? parsed.isNegative() : parsed.lte(0))) {
    throw new Error(
      allowZero
        ? `${fieldName} cannot be negative.`
        : `${fieldName} must be greater than zero.`,
    )
  }

  return parsed
}

function money(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function discountAmount(base: Decimal, discount: Discount, fieldName: string): Decimal {
  if (discount.kind === 'none') return new Amount(0)

  if (discount.kind === 'percentage') {
    const percentage = parseAmount(
      discount.value,
      moneyPattern,
      `${fieldName} percentage`,
      true,
    )

    if (percentage.gt(100)) {
      throw new Error(`${fieldName} percentage cannot exceed 100%.`)
    }

    return money(base.times(percentage).div(100))
  }

  const fixed = money(
    parseAmount(discount.value, moneyPattern, `${fieldName} amount`, true),
  )

  if (fixed.gt(base)) {
    throw new Error(`${fieldName} cannot exceed the amount being discounted.`)
  }

  return fixed
}

function allocateDiscount(
  discount: Decimal,
  lines: { id: string; amount: Decimal }[],
): Map<string, Decimal> {
  const result = new Map<string, Decimal>(lines.map((line) => [line.id, new Amount(0)]))
  if (discount.isZero()) return result

  const totalBasis = lines.reduce(
    (total, line) => total.plus(line.amount),
    new Amount(0),
  )

  if (totalBasis.isZero()) {
    throw new Error('Cannot allocate an invoice discount across a zero subtotal.')
  }

  const discountCents = discount.times(100)
  const allocations = lines.map((line, index) => {
    const exactCents = discountCents.times(line.amount).div(totalBasis)
    const cents = exactCents.floor()

    return {
      id: line.id,
      index,
      cents,
      remainder: exactCents.minus(cents),
    }
  })

  const floorTotal = allocations.reduce(
    (total, allocation) => total.plus(allocation.cents),
    new Amount(0),
  )
  const remainingCents = discountCents.minus(floorTotal)

  if (!remainingCents.isInteger()) {
    throw new Error('Unable to reconcile invoice discount rounding.')
  }

  const pennies = remainingCents.toNumber()

  if (!Number.isSafeInteger(pennies) || pennies < 0 || pennies >= allocations.length) {
    throw new Error('Invoice discount rounding remainder is invalid.')
  }

  const remainderOrder = [...allocations].sort((a, b) => {
    const comparison = b.remainder.comparedTo(a.remainder)
    return comparison || lines[a.index].id.localeCompare(lines[b.index].id)
  })

  for (let index = 0; index < pennies; index += 1) {
    const allocation = allocations.find(
      (item) => item.id === remainderOrder[index].id,
    )

    if (!allocation) {
      throw new Error('Unable to allocate invoice discount rounding remainder.')
    }

    allocation.cents = allocation.cents.plus(1)
  }

  for (const allocation of allocations) {
    result.set(allocation.id, allocation.cents.div(100))
  }

  return result
}

export function calculateSale(
  lines: SaleLineInput[],
  invoiceDiscount: Discount,
  amountPaid: string,
): SaleCalculation {
  if (lines.length === 0) {
    throw new Error('Add at least one product to the bill.')
  }

  const seenIds = new Set<string>()
  const calculated = lines.map((line) => {
    if (!line.id.trim() || seenIds.has(line.id)) {
      throw new Error('Sale line IDs must be present and unique.')
    }
    seenIds.add(line.id)

    const quantity = parseAmount(line.quantity, quantityPattern, 'Quantity', false)
    const unitPrice = parseAmount(line.unitPrice, moneyPattern, 'Selling price', false)
    const minimum = line.minimumUnitPrice?.trim()

    if (minimum) {
      const minimumPrice = parseAmount(minimum, moneyPattern, 'Minimum selling price', true)
      if (unitPrice.lt(minimumPrice)) {
        throw new Error(`Selling price for line ${line.id} is below its minimum price.`)
      }
    }

    const grossAmount = money(quantity.times(unitPrice))
    const lineDiscount = discountAmount(grossAmount, line.discount, 'Line discount')
    const afterLineDiscount = grossAmount.minus(lineDiscount)

    let costOfGoods: Decimal | null = null
    if (line.unitCost !== null) {
      const unitCost = parseAmount(line.unitCost, costPattern, 'Unit cost', true)
      costOfGoods = money(quantity.times(unitCost))
    }

    return {
      id: line.id,
      quantity,
      unitPrice,
      grossAmount,
      lineDiscount,
      afterLineDiscount,
      costOfGoods,
    }
  })

  const subtotalBeforeDiscounts = calculated.reduce(
    (total, line) => total.plus(line.grossAmount),
    new Amount(0),
  )

  const lineDiscountTotal = calculated.reduce(
    (total, line) => total.plus(line.lineDiscount),
    new Amount(0),
  )

  const subtotalAfterLineDiscounts = calculated.reduce(
    (total, line) => total.plus(line.afterLineDiscount),
    new Amount(0),
  )

  const invoiceDiscountTotal = discountAmount(
    subtotalAfterLineDiscounts,
    invoiceDiscount,
    'Invoice discount',
  )

  const discountShares = allocateDiscount(
    invoiceDiscountTotal,
    calculated.map((line) => ({
      id: line.id,
      amount: line.afterLineDiscount,
    })),
  )

  const totalPayable = money(
    subtotalAfterLineDiscounts.minus(invoiceDiscountTotal),
  )
  const paid = money(parseAmount(amountPaid, moneyPattern, 'Amount paid', true))

  if (paid.gt(totalPayable)) {
    throw new Error('Amount paid cannot exceed the bill total.')
  }

  const costIsKnown = calculated.every((line) => line.costOfGoods !== null)

  const resultLines: SaleLineCalculation[] = calculated.map((line) => {
    const invoiceDiscountShare = discountShares.get(line.id) ?? new Amount(0)
    const netAmount = money(line.afterLineDiscount.minus(invoiceDiscountShare))
    const costOfGoods = line.costOfGoods
    const grossProfit =
      costOfGoods === null ? null : money(netAmount.minus(costOfGoods))

    return {
      id: line.id,
      quantity: line.quantity.toFixed(6),
      unitPrice: line.unitPrice.toFixed(2),
      grossAmount: line.grossAmount.toFixed(2),
      lineDiscount: line.lineDiscount.toFixed(2),
      invoiceDiscountShare: invoiceDiscountShare.toFixed(2),
      netAmount: netAmount.toFixed(2),
      costOfGoods: costOfGoods?.toFixed(2) ?? null,
      grossProfit: grossProfit?.toFixed(2) ?? null,
    }
  })

  const totalCost = costIsKnown
    ? calculated.reduce(
        (total, line) => total.plus(line.costOfGoods ?? 0),
        new Amount(0),
      )
    : null

  const grossProfit =
    totalCost === null ? null : money(totalPayable.minus(totalCost))

  const grossMarginPercent =
    grossProfit === null || totalPayable.isZero()
      ? null
      : grossProfit
          .div(totalPayable)
          .times(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toFixed(2)

  return {
    lines: resultLines,
    subtotalBeforeDiscounts: money(subtotalBeforeDiscounts).toFixed(2),
    lineDiscountTotal: money(lineDiscountTotal).toFixed(2),
    subtotalAfterLineDiscounts: money(subtotalAfterLineDiscounts).toFixed(2),
    invoiceDiscountTotal: invoiceDiscountTotal.toFixed(2),
    totalPayable: totalPayable.toFixed(2),
    amountPaid: paid.toFixed(2),
    balanceDue: money(totalPayable.minus(paid)).toFixed(2),
    costOfGoods: totalCost === null ? null : money(totalCost).toFixed(2),
    grossProfit: grossProfit?.toFixed(2) ?? null,
    grossMarginPercent,
  }
}