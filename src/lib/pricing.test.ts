import { describe, expect, it } from 'vitest'
import {
  applyMinimumSellingPrice,
  calculateSellingPrice,
  calculateTaxBreakdown,
} from './pricing'

describe('selling price calculations', () => {
  it('uses gross margin rather than markup', () => {
    expect(
      calculateSellingPrice('100.00', {
        kind: 'gross_margin',
        value: '20',
      }),
    ).toEqual({
      recommendedPrice: '125.00',
      expectedGrossProfit: '25.00',
      expectedGrossMarginPercent: '20.00',
    })
  })

  it('supports a fixed profit amount', () => {
    expect(
      calculateSellingPrice('100.00', {
        kind: 'fixed_profit',
        value: '25.00',
      }),
    ).toEqual({
      recommendedPrice: '125.00',
      expectedGrossProfit: '25.00',
      expectedGrossMarginPercent: '20.00',
    })
  })

  it('accepts six-decimal weighted-average unit costs', () => {
    expect(
      calculateSellingPrice('1.234567', {
        kind: 'gross_margin',
        value: '20',
      }),
    ).toEqual({
      recommendedPrice: '1.54',
      expectedGrossProfit: '0.31',
      expectedGrossMarginPercent: '20.13',
    })
  })

  it('rejects a 100 percent gross margin target', () => {
    expect(() =>
      calculateSellingPrice('100.00', {
        kind: 'gross_margin',
        value: '100',
      }),
    ).toThrow('Gross margin must be less than 100%.')
  })

  it('applies the minimum price floor', () => {
    expect(applyMinimumSellingPrice('110.00', '120.00')).toBe('120.00')
    expect(applyMinimumSellingPrice('130.00', '120.00')).toBe('130.00')
  })
})

describe('tax breakdown arithmetic', () => {
  it('adds tax to a tax-exclusive price', () => {
    expect(calculateTaxBreakdown('100.00', '18', false)).toEqual({
      taxableValue: '100.00',
      taxAmount: '18.00',
      totalPrice: '118.00',
    })
  })

  it('extracts tax from a tax-inclusive price', () => {
    expect(calculateTaxBreakdown('118.00', '18', true)).toEqual({
      taxableValue: '100.00',
      taxAmount: '18.00',
      totalPrice: '118.00',
    })
  })
})