import { describe, expect, it } from 'vitest'
import { allocatePurchaseExpense } from './expenseAllocation'
import type { ExpenseAllocationLineInput } from './expenseAllocation'

function makeLine(
  lineId: string,
  purchaseValue: string,
  quantity = '1',
): ExpenseAllocationLineInput {
  return {
    lineId,
    purchaseValue,
    quantity,
  }
}

describe('allocatePurchaseExpense', () => {
  it('allocates proportionally by purchase value', () => {
    const result = allocatePurchaseExpense('1600', 'purchase_value', [
      makeLine('line-a', '1000'),
      makeLine('line-b', '5000'),
      makeLine('line-c', '10000'),
    ])

    expect(result).toEqual([
      { lineId: 'line-a', allocatedAmount: '100.00' },
      { lineId: 'line-b', allocatedAmount: '500.00' },
      { lineId: 'line-c', allocatedAmount: '1000.00' },
    ])
  })

  it('allocates by weight and volume with exact paise totals', () => {
    expect(
      allocatePurchaseExpense('100.00', 'weight', [
        { ...makeLine('heavy', '0'), weight: '3' },
        { ...makeLine('light', '0'), weight: '1' },
      ]),
    ).toEqual([
      { lineId: 'heavy', allocatedAmount: '75.00' },
      { lineId: 'light', allocatedAmount: '25.00' },
    ])

    expect(
      allocatePurchaseExpense('40.00', 'volume', [
        { ...makeLine('small-volume', '0'), volume: '1' },
        { ...makeLine('large-volume', '0'), volume: '4' },
      ]),
    ).toEqual([
      { lineId: 'small-volume', allocatedAmount: '8.00' },
      { lineId: 'large-volume', allocatedAmount: '32.00' },
    ])
  })

  it('preserves fractional bases up to twelve decimal places', () => {
    expect(
      allocatePurchaseExpense('1.00', 'weight', [
        { ...makeLine('tiny-a', '0'), weight: '0.000000000001' },
        { ...makeLine('tiny-b', '0'), weight: '0.000000000002' },
      ]),
    ).toEqual([
      { lineId: 'tiny-a', allocatedAmount: '0.33' },
      { lineId: 'tiny-b', allocatedAmount: '0.67' },
    ])
  })

  it('distributes paise rounding deterministically and exactly', () => {
    const result = allocatePurchaseExpense('0.05', 'equal', [
      makeLine('line-z', '1'),
      makeLine('line-a', '1'),
      makeLine('line-m', '1'),
    ])

    expect(result).toEqual([
      { lineId: 'line-z', allocatedAmount: '0.01' },
      { lineId: 'line-a', allocatedAmount: '0.02' },
      { lineId: 'line-m', allocatedAmount: '0.02' },
    ])

    const total = result.reduce(
      (sum, allocation) => sum + Math.round(Number(allocation.allocatedAmount) * 100),
      0,
    )
    expect(total).toBe(5)
  })

  it('allocates manually when amounts exactly match the expense', () => {
    const result = allocatePurchaseExpense('100.00', 'manual', [
      { ...makeLine('line-a', '1000'), manualAmount: '60.25' },
      { ...makeLine('line-b', '2000'), manualAmount: '39.75' },
    ])

    expect(result).toEqual([
      { lineId: 'line-a', allocatedAmount: '60.25' },
      { lineId: 'line-b', allocatedAmount: '39.75' },
    ])
  })

  it('rejects manual allocations that do not equal the expense', () => {
    expect(() =>
      allocatePurchaseExpense('100.00', 'manual', [
        { ...makeLine('line-a', '1000'), manualAmount: '60.00' },
        { ...makeLine('line-b', '2000'), manualAmount: '39.00' },
      ]),
    ).toThrow('Manual allocations total')
  })

  it('rejects a zero expense', () => {
    expect(() =>
      allocatePurchaseExpense('0.00', 'equal', [makeLine('line-a', '1000')]),
    ).toThrow('Expense amount must be greater than zero.')
  })

  it('rejects allocation when the selected basis totals zero', () => {
    expect(() =>
      allocatePurchaseExpense('10.00', 'purchase_value', [
        makeLine('line-a', '0'),
        makeLine('line-b', '0'),
      ]),
    ).toThrow('The total purchase_value allocation basis must be greater than zero.')
  })

  it('rejects duplicate purchase line IDs', () => {
    expect(() =>
      allocatePurchaseExpense('10.00', 'equal', [
        makeLine('duplicate', '100'),
        makeLine('duplicate', '200'),
      ]),
    ).toThrow('Duplicate purchase line ID: duplicate')
  })
})