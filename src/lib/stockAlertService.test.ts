import { describe, expect, it } from 'vitest'
import { calculateStockAlert } from './stockAlertService'
import type { Product } from '../types/catalog'
import type { InventoryValuation } from '../types/inventory'

function product(overrides: Partial<Product> = {}): Product {
  const now = '2026-01-01T00:00:00.000Z'
  return {
    id: 'product-a',
    originalName: 'Product A',
    shopNameEn: 'Product A',
    shopNameGu: '',
    sku: 'PROD-A',
    categoryId: 'category-a',
    stockUnit: 'Piece',
    purchaseUnit: 'Piece',
    purchaseToStockFactor: '1',
    minimumStockQuantity: '10',
    isArchived: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('stock alerts', () => {
  it('marks zero stock as out and calculates the reorder shortage', () => {
    expect(
      calculateStockAlert(product(), '0.000000'),
    ).toEqual({
      productId: 'product-a',
      productName: 'Product A',
      sku: 'PROD-A',
      stockUnit: 'Piece',
      quantityOnHand: '0.000000',
      minimumStockQuantity: '10.000000',
      shortage: '10.000000',
      status: 'out',
      valuationStatus: 'valued',
    })
  })

  it('marks stock below minimum as low and healthy stock as ok', () => {
    expect(calculateStockAlert(product(), '4.500000').status).toBe('low')
    expect(calculateStockAlert(product(), '4.500000').shortage).toBe('5.500000')
    expect(calculateStockAlert(product(), '10.000000').status).toBe('ok')
  })

  it('reports unvalued stock and rejects malformed stored quantities', () => {
    const valuation: InventoryValuation = {
      productId: 'product-a',
      inventoryValue: '0.00',
      status: 'unvalued',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    expect(
      calculateStockAlert(product(), '2.000000', valuation).valuationStatus,
    ).toBe('unvalued')
    expect(() => calculateStockAlert(product(), '-1')).toThrow(
      'Stored stock quantity is invalid.',
    )
  })

  it('rejects malformed minimum stock levels', () => {
    expect(() =>
      calculateStockAlert(product({ minimumStockQuantity: '-2' }), '1'),
    ).toThrow('Minimum stock for Product A is invalid.')
  })
})
