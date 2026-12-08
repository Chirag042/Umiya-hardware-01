import Decimal from 'decimal.js'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const moneyPattern = /^\d+(?:\.\d{1,2})?$/

export type ValuationStatus = 'valued' | 'unvalued'

export interface InventoryValuationState {
  quantityOnHand: string
  inventoryValue: string
  status: ValuationStatus
}

export interface StockIssueResult {
  state: InventoryValuationState
  costOfGoods: string
}

function parseQuantity(value: string, fieldName: string): Decimal {
  const clean = value.trim()

  if (!quantityPattern.test(clean)) {
    throw new Error(`${fieldName} must have up to 6 decimal places.`)
  }

  const quantity = new Amount(clean)

  if (!quantity.isFinite() || quantity.lte(0)) {
    throw new Error(`${fieldName} must be greater than zero.`)
  }

  return quantity
}

function parseMoney(value: string, fieldName: string): Decimal {
  const clean = value.trim()

  if (!moneyPattern.test(clean)) {
    throw new Error(`${fieldName} must be a non-negative INR amount with up to 2 decimal places.`)
  }

  const amount = new Amount(clean)

  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`${fieldName} cannot be negative.`)
  }

  return amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function parseState(state: InventoryValuationState): {
  quantity: Decimal
  value: Decimal
} {
  const quantity = new Amount(state.quantityOnHand)
  const value = new Amount(state.inventoryValue)

  if (!quantity.isFinite() || quantity.isNegative()) {
    throw new Error('Stored stock quantity is invalid.')
  }

  if (!value.isFinite() || value.isNegative()) {
    throw new Error('Stored inventory value is invalid.')
  }

  if (state.status === 'valued' && quantity.isZero() && !value.isZero()) {
    throw new Error('Empty stock cannot have a non-zero inventory value.')
  }

  return { quantity, value }
}

export function createEmptyValuation(): InventoryValuationState {
  return {
    quantityOnHand: '0.000000',
    inventoryValue: '0.00',
    status: 'valued',
  }
}

export function createUnvaluedOpeningStock(
  quantityOnHand: string,
): InventoryValuationState {
  const quantity = parseQuantity(quantityOnHand, 'Opening quantity')

  return {
    quantityOnHand: quantity.toFixed(6),
    // This is a placeholder, not a claim that the stock has zero cost.
    inventoryValue: '0.00',
    status: 'unvalued',
  }
}

export function assignOpeningValue(
  state: InventoryValuationState,
  openingValue: string,
): InventoryValuationState {
  if (state.status !== 'unvalued') {
    throw new Error('Opening value can only be assigned to unvalued stock.')
  }

  const { quantity } = parseState(state)
  if (quantity.isZero()) {
    throw new Error('Cannot assign an opening value when stock quantity is zero.')
  }

  const value = parseMoney(openingValue, 'Opening inventory value')

  return {
    quantityOnHand: quantity.toFixed(6),
    inventoryValue: value.toFixed(2),
    status: 'valued',
  }
}

export function receiveStockAtLandedCost(
  state: InventoryValuationState,
  receivedQuantity: string,
  landedCostTotal: string,
): InventoryValuationState {
  if (state.status !== 'valued') {
    throw new Error('Assign an opening value before valuing additional stock.')
  }

  const { quantity: currentQuantity, value: currentValue } = parseState(state)
  const quantity = parseQuantity(receivedQuantity, 'Received quantity')
  const cost = parseMoney(landedCostTotal, 'Landed cost')

  return {
    quantityOnHand: currentQuantity.plus(quantity).toFixed(6),
    inventoryValue: currentValue.plus(cost).toFixed(2),
    status: 'valued',
  }
}

export function getAverageUnitCost(
  state: InventoryValuationState,
): string | null {
  if (state.status !== 'valued') {
    throw new Error('Average unit cost is unavailable while stock is unvalued.')
  }

  const { quantity, value } = parseState(state)

  if (quantity.isZero()) {
    return null
  }

  return value.div(quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6)
}

export function issueStockAtAverageCost(
  state: InventoryValuationState,
  issuedQuantity: string,
): StockIssueResult {
  if (state.status !== 'valued') {
    throw new Error('Assign an opening value before calculating stock issue cost.')
  }

  const { quantity: currentQuantity, value: currentValue } = parseState(state)
  const quantity = parseQuantity(issuedQuantity, 'Issued quantity')

  if (quantity.gt(currentQuantity)) {
    throw new Error('Issued quantity exceeds available stock.')
  }

  const costOfGoods = quantity.equals(currentQuantity)
    ? currentValue
    : currentValue
        .div(currentQuantity)
        .times(quantity)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

  return {
    state: {
      quantityOnHand: currentQuantity.minus(quantity).toFixed(6),
      inventoryValue: currentValue.minus(costOfGoods).toFixed(2),
      status: 'valued',
    },
    costOfGoods: costOfGoods.toFixed(2),
  }
}