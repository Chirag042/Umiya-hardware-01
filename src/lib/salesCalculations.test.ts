import { describe, expect, it } from 'vitest'
import { calculateSale } from './salesCalculations'

describe('calculateSale', () => {
  it('calculates line and invoice discounts, partial payment, and gross profit', () => {
    const result = calculateSale(
      [
        {
          id: 'line-a',
          quantity: '2',
          unitPrice: '100.00',
          unitCost: '50.000000',
          discount: { kind: 'percentage', value: '10' },
        },
      ],
      { kind: 'percentage', value: '10' },
      '50.00',
    )

    expect(result.subtotalBeforeDiscounts).toBe('200.00')
    expect(result.lineDiscountTotal).toBe('20.00')
    expect(result.subtotalAfterLineDiscounts).toBe('180.00')
    expect(result.invoiceDiscountTotal).toBe('18.00')
    expect(result.totalPayable).toBe('162.00')
    expect(result.balanceDue).toBe('112.00')
    expect(result.costOfGoods).toBe('100.00')
    expect(result.grossProfit).toBe('62.00')
    expect(result.grossMarginPercent).toBe('38.27')
    expect(result.lines[0].invoiceDiscountShare).toBe('18.00')
  })

  it('allocates invoice discount rounding exactly across lines', () => {
    const result = calculateSale(
      [
        {
          id: 'line-c',
          quantity: '1',
          unitPrice: '1.00',
          unitCost: null,
          discount: { kind: 'none' },
        },
        {
          id: 'line-a',
          quantity: '1',
          unitPrice: '1.00',
          unitCost: null,
          discount: { kind: 'none' },
        },
        {
          id: 'line-b',
          quantity: '1',
          unitPrice: '1.00',
          unitCost: null,
          discount: { kind: 'none' },
        },
      ],
      { kind: 'fixed', value: '0.02' },
      '0.00',
    )

    expect(result.totalPayable).toBe('2.98')
    expect(
      result.lines.reduce(
        (total, line) => total + Math.round(Number(line.invoiceDiscountShare) * 100),
        0,
      ),
    ).toBe(2)
  })

  it('keeps profit unavailable if any product cost is unknown', () => {
    const result = calculateSale(
      [
        {
          id: 'line-a',
          quantity: '1',
          unitPrice: '25.00',
          unitCost: null,
          discount: { kind: 'none' },
        },
      ],
      { kind: 'none' },
      '0.00',
    )

    expect(result.totalPayable).toBe('25.00')
    expect(result.costOfGoods).toBeNull()
    expect(result.grossProfit).toBeNull()
    expect(result.grossMarginPercent).toBeNull()
  })

  it('rejects selling below the configured minimum', () => {
    expect(() =>
      calculateSale(
        [
          {
            id: 'line-a',
            quantity: '1',
            unitPrice: '99.00',
            unitCost: '70.00',
            minimumUnitPrice: '100.00',
            discount: { kind: 'none' },
          },
        ],
        { kind: 'none' },
        '0.00',
      ),
    ).toThrow('is below its minimum price')
  })

  it('rejects payment greater than the bill total', () => {
    expect(() =>
      calculateSale(
        [
          {
            id: 'line-a',
            quantity: '1',
            unitPrice: '50.00',
            unitCost: '20.00',
            discount: { kind: 'none' },
          },
        ],
        { kind: 'none' },
        '60.00',
      ),
    ).toThrow('Amount paid cannot exceed the bill total.')
  })
})