import { describe, expect, it } from 'vitest'
import {
  assignOpeningValue,
  createEmptyValuation,
  createUnvaluedOpeningStock,
  getAverageUnitCost,
  issueStockAtAverageCost,
  receiveStockAtLandedCost,
} from './weightedAverage'

describe('weighted-average inventory valuation', () => {
  it('updates average cost when stock is received at a different cost', () => {
    const firstReceipt = receiveStockAtLandedCost(
      createEmptyValuation(),
      '10',
      '100.00',
    )

    const secondReceipt = receiveStockAtLandedCost(
      firstReceipt,
      '10',
      '200.00',
    )

    expect(secondReceipt).toEqual({
      quantityOnHand: '20.000000',
      inventoryValue: '300.00',
      status: 'valued',
    })
    expect(getAverageUnitCost(secondReceipt)).toBe('15.000000')
  })

  it('calculates cost of goods sold using the current weighted average', () => {
    const state = receiveStockAtLandedCost(
      createEmptyValuation(),
      '20',
      '300.00',
    )

    const result = issueStockAtAverageCost(state, '4.5')

    expect(result.costOfGoods).toBe('67.50')
    expect(result.state).toEqual({
      quantityOnHand: '15.500000',
      inventoryValue: '232.50',
      status: 'valued',
    })
  })

  it('uses the remaining inventory value when all remaining stock is issued', () => {
    const state = receiveStockAtLandedCost(
      createEmptyValuation(),
      '3',
      '10.00',
    )

    const result = issueStockAtAverageCost(state, '3')

    expect(result.costOfGoods).toBe('10.00')
    expect(result.state).toEqual({
      quantityOnHand: '0.000000',
      inventoryValue: '0.00',
      status: 'valued',
    })
    expect(getAverageUnitCost(result.state)).toBeNull()
  })

  it('requires an opening value before valuing existing stock', () => {
    const unvalued = createUnvaluedOpeningStock('5')

    expect(() => getAverageUnitCost(unvalued)).toThrow(
      'Average unit cost is unavailable while stock is unvalued.',
    )

    expect(() =>
      receiveStockAtLandedCost(unvalued, '2', '20.00'),
    ).toThrow('Assign an opening value before valuing additional stock.')

    const valued = assignOpeningValue(unvalued, '40.00')

    expect(getAverageUnitCost(valued)).toBe('8.000000')
  })

  it('rejects issues that exceed available quantity', () => {
    const state = receiveStockAtLandedCost(
      createEmptyValuation(),
      '2',
      '20.00',
    )

    expect(() => issueStockAtAverageCost(state, '2.5')).toThrow(
      'Issued quantity exceeds available stock.',
    )
  })
})