import Decimal from 'decimal.js'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const unitCostPattern = /^\d+(?:\.\d{1,6})?$/
const percentagePattern = /^\d+(?:\.\d{1,2})?$/

export type ProfitTarget =
  | { kind: 'gross_margin'; value: string }
  | { kind: 'fixed_profit'; value: string }

export interface SellingPriceResult {
  recommendedPrice: string
  expectedGrossProfit: string
  expectedGrossMarginPercent: string
}

export interface TaxBreakdown {
  taxableValue: string
  taxAmount: string
  totalPrice: string
}

function parseAmount(
  value: string,
  fieldName: string,
  pattern = moneyPattern,
  precisionDescription = '2 decimal places',
): Decimal {
  const clean = value.trim()

  if (!pattern.test(clean)) {
    throw new Error(
      `${fieldName} must be a non-negative amount with up to ${precisionDescription}.`,
    )
  }

  const amount = new Amount(clean)

  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`${fieldName} cannot be negative.`)
  }

  return amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function parsePercentage(value: string, fieldName: string): Decimal {
  const clean = value.trim()

  if (!percentagePattern.test(clean)) {
    throw new Error(`${fieldName} must be a percentage with up to 2 decimal places.`)
  }

  const percentage = new Amount(clean)

  if (!percentage.isFinite() || percentage.isNegative() || percentage.gt(100)) {
    throw new Error(`${fieldName} must be between 0 and 100.`)
  }

  return percentage
}

export function calculateSellingPrice(
  actualCost: string,
  target: ProfitTarget,
): SellingPriceResult {
  const cost = parseAmount(
    actualCost,
    'Actual cost',
    unitCostPattern,
    '6 decimal places',
  )
  let recommendedPrice: Decimal

  if (target.kind === 'gross_margin') {
    const marginPercent = parsePercentage(target.value, 'Gross margin')

    if (marginPercent.gte(100)) {
      throw new Error('Gross margin must be less than 100%.')
    }

    const margin = marginPercent.div(100)
    recommendedPrice = margin.isZero()
      ? cost
      : cost.div(new Amount(1).minus(margin))
  } else {
    const fixedProfit = parseAmount(target.value, 'Fixed profit')
    recommendedPrice = cost.plus(fixedProfit)
  }

  recommendedPrice = recommendedPrice.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

  if (recommendedPrice.isZero()) {
    return {
      recommendedPrice: '0.00',
      expectedGrossProfit: '0.00',
      expectedGrossMarginPercent: '0.00',
    }
  }

  const grossProfit = recommendedPrice.minus(cost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  const actualMarginPercent = grossProfit
    .div(recommendedPrice)
    .times(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

  return {
    recommendedPrice: recommendedPrice.toFixed(2),
    expectedGrossProfit: grossProfit.toFixed(2),
    expectedGrossMarginPercent: actualMarginPercent.toFixed(2),
  }
}

export function applyMinimumSellingPrice(
  proposedPrice: string,
  minimumPrice: string,
): string {
  const proposed = parseAmount(proposedPrice, 'Proposed selling price')
  const minimum = parseAmount(minimumPrice, 'Minimum selling price')

  return Decimal.max(proposed, minimum).toFixed(2)
}

/**
 * Calculates the tax presentation for a configured rate.
 * This is arithmetic only; it does not determine GST registration,
 * invoice eligibility, rates, or legal compliance.
 */
export function calculateTaxBreakdown(
  enteredPrice: string,
  taxRatePercent: string,
  priceIncludesTax: boolean,
): TaxBreakdown {
  const price = parseAmount(enteredPrice, 'Price')
  const taxRate = parsePercentage(taxRatePercent, 'Tax rate')
  const multiplier = new Amount(1).plus(taxRate.div(100))

  if (priceIncludesTax) {
    if (multiplier.isZero()) {
      throw new Error('Tax rate produces an invalid price multiplier.')
    }

    const taxableValue = price.div(multiplier).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    const taxAmount = price.minus(taxableValue).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

    return {
      taxableValue: taxableValue.toFixed(2),
      taxAmount: taxAmount.toFixed(2),
      totalPrice: price.toFixed(2),
    }
  }

  const taxAmount = price
    .times(taxRate)
    .div(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

  return {
    taxableValue: price.toFixed(2),
    taxAmount: taxAmount.toFixed(2),
    totalPrice: price.plus(taxAmount).toFixed(2),
  }
}