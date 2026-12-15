import Decimal from 'decimal.js'
import type { ExpenseAllocationMethod } from '../types/purchase'

const Money = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const Basis = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const currencyPattern = /^\d+(?:\.\d{1,2})?$/
const basisPattern = /^\d+(?:\.\d{1,12})?$/

export interface ExpenseAllocationLineInput {
  lineId: string

  // Net purchase value before recoverable purchase taxes.
  purchaseValue: string

  // Quantity expressed in the same stock unit across all lines.
  quantity: string

  weight?: string
  volume?: string

  // Required for manual allocation; use "0" for an unallocated line.
  manualAmount?: string
}

export interface ExpenseAllocationResult {
  lineId: string
  allocatedAmount: string
}

export function allocatePurchaseExpense(
  amount: string,
  method: ExpenseAllocationMethod,
  lines: ExpenseAllocationLineInput[],
): ExpenseAllocationResult[] {
  const cleanAmount = amount.trim()

  if (!currencyPattern.test(cleanAmount)) {
    throw new Error('Expense amount must be a positive INR amount with up to 2 decimal places.')
  }

  const expenseAmount = new Money(cleanAmount)

  if (!expenseAmount.isFinite() || expenseAmount.lte(0)) {
    throw new Error('Expense amount must be greater than zero.')
  }

  if (lines.length === 0) {
    throw new Error('Add at least one purchase line before allocating an expense.')
  }

  const seenLineIds = new Set<string>()

  for (const line of lines) {
    if (!line.lineId.trim()) {
      throw new Error('Every purchase line must have an ID.')
    }

    if (seenLineIds.has(line.lineId)) {
      throw new Error(`Duplicate purchase line ID: ${line.lineId}`)
    }

    seenLineIds.add(line.lineId)
  }

  if (method === 'manual') {
    return allocateManually(expenseAmount, lines)
  }

  const weights = lines.map((line) => ({
    lineId: line.lineId,
    weight: getBasis(line, method),
  }))

  const totalWeight = weights.reduce(
    (total, entry) => total.plus(entry.weight),
    new Basis(0),
  )

  if (totalWeight.lte(0)) {
    throw new Error(`The total ${method} allocation basis must be greater than zero.`)
  }

  const totalCents = expenseAmount.times(100)

  if (!totalCents.isInteger()) {
    throw new Error('Expense amount must resolve to whole paise.')
  }

  const allocations = weights.map((entry, index) => {
    const exactCents = totalCents.times(entry.weight).div(totalWeight)
    const wholeCents = exactCents.floor()

    return {
      lineId: entry.lineId,
      index,
      cents: wholeCents,
      fractionalRemainder: exactCents.minus(wholeCents),
    }
  })

  const allocatedCents = allocations.reduce(
    (total, allocation) => total.plus(allocation.cents),
    new Money(0),
  )

  const remainingCents = totalCents.minus(allocatedCents)

  if (!remainingCents.isInteger()) {
    throw new Error('Unable to reconcile expense rounding.')
  }

  const penniesToDistribute = remainingCents.toNumber()

  if (
    !Number.isSafeInteger(penniesToDistribute) ||
    penniesToDistribute < 0 ||
    penniesToDistribute >= allocations.length
  ) {
    throw new Error('Expense rounding remainder is outside the expected range.')
  }

  const remainderOrder = [...allocations].sort((a, b) => {
    const remainderComparison = b.fractionalRemainder.comparedTo(a.fractionalRemainder)

    if (remainderComparison !== 0) {
      return remainderComparison
    }

    // Stable tie-break so repeated calculations produce the same result.
    return lines[a.index].lineId.localeCompare(lines[b.index].lineId)
  })

  for (let index = 0; index < penniesToDistribute; index += 1) {
    const targetLineId = remainderOrder[index].lineId
    const allocation = allocations.find((item) => item.lineId === targetLineId)

    if (!allocation) {
      throw new Error('Unable to apply expense rounding remainder.')
    }

    allocation.cents = allocation.cents.plus(1)
  }

  return allocations
    .sort((a, b) => a.index - b.index)
    .map((allocation) => ({
      lineId: allocation.lineId,
      allocatedAmount: allocation.cents.div(100).toFixed(2),
    }))
}

function getBasis(
  line: ExpenseAllocationLineInput,
  method: Exclude<ExpenseAllocationMethod, 'manual'>,
): Decimal {
  if (method === 'equal') {
    return new Basis(1)
  }

  let rawValue: string | undefined

  switch (method) {
    case 'purchase_value':
      rawValue = line.purchaseValue
      break
    case 'quantity':
      rawValue = line.quantity
      break
    case 'weight':
      rawValue = line.weight
      break
    case 'volume':
      rawValue = line.volume
      break
  }

  if (rawValue === undefined || rawValue.trim() === '') {
    throw new Error(`A ${method} basis is required for purchase line ${line.lineId}.`)
  }

  const cleanValue = rawValue.trim()

  if (!basisPattern.test(cleanValue)) {
    throw new Error(
      `The ${method} basis for purchase line ${line.lineId} must be a non-negative decimal with up to 12 fractional digits.`,
    )
  }

  const value = new Basis(cleanValue)

  if (!value.isFinite() || value.isNegative()) {
    throw new Error(`The ${method} basis for purchase line ${line.lineId} cannot be negative.`)
  }

  return value
}

function allocateManually(
  expenseAmount: Decimal,
  lines: ExpenseAllocationLineInput[],
): ExpenseAllocationResult[] {
  const expectedCents = expenseAmount.times(100)

  if (!expectedCents.isInteger()) {
    throw new Error('Expense amount must resolve to whole paise.')
  }

  const allocations = lines.map((line) => {
    const rawAmount = line.manualAmount?.trim() ?? '0'

    if (!currencyPattern.test(rawAmount)) {
      throw new Error(
        `Manual allocation for purchase line ${line.lineId} must be a non-negative amount with up to 2 decimal places.`,
      )
    }

    const value = new Money(rawAmount)

    if (!value.isFinite() || value.isNegative()) {
      throw new Error(`Manual allocation for purchase line ${line.lineId} cannot be negative.`)
    }

    return {
      lineId: line.lineId,
      amount: value,
    }
  })

  const allocatedTotal = allocations.reduce(
    (total, allocation) => total.plus(allocation.amount),
    new Money(0),
  )

  if (!allocatedTotal.equals(expenseAmount)) {
    throw new Error(
      `Manual allocations total ₹${allocatedTotal.toFixed(2)}; they must equal the expense ₹${expenseAmount.toFixed(2)}.`,
    )
  }

  return allocations.map((allocation) => ({
    lineId: allocation.lineId,
    allocatedAmount: allocation.amount.toFixed(2),
  }))
}