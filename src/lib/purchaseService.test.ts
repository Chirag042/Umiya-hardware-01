import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { postPurchase } from './purchaseService'
import type { Product } from '../types/catalog'
import type { PostPurchaseInput } from './purchaseService'
import type { PurchaseLine } from '../types/purchase'

function makeProduct(id: string, name: string): Product {
  const now = new Date().toISOString()

  return {
    id,
    originalName: name,
    shopNameEn: name,
    shopNameGu: '',
    sku: `${id}-SKU`,
    categoryId: 'test-category',
    stockUnit: 'Piece',
    purchaseUnit: 'Box',
    purchaseToStockFactor: '1',
    minimumStockQuantity: '0',
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  }
}

function makePurchase(
  id: string,
  lineId: string,
  productId: string,
): PostPurchaseInput {
  return {
    id,
    supplierName: 'Test Supplier',
    supplierInvoiceNumber: `TEST-${id}`,
    purchaseDate: '2026-12-08',
    lines: [
      {
        id: lineId,
        productId,
        quantityPurchaseUnit: '1',
        unitPriceExcludingTax: '100',
        purchaseTaxAmount: '0',
        recoverableTaxAmount: '0',
      },
    ],
    expenses: [],
  }
}

function makeExistingPurchaseLine(id: string): PurchaseLine {
  return {
    id,
    purchaseId: 'existing-purchase',
    productId: 'product-a',
    productNameSnapshot: 'Existing product',
    quantityPurchaseUnit: '1',
    purchaseUnitSnapshot: 'Box',
    stockUnitSnapshot: 'Piece',
    purchaseToStockFactorSnapshot: '1',
    quantityStockUnit: '1',
    unitPriceExcludingTax: '1.0000',
    lineValueExcludingTax: '1.00',
    purchaseTaxAmount: '0.00',
    recoverableTaxAmount: '0.00',
    allocatedExpenseAmount: '0.00',
    landedCostTotal: '1.00',
    landedCostPerStockUnit: '1.000000',
  }
}

describe('postPurchase', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      [
        db.products,
        db.purchases,
        db.purchaseLines,
        db.purchaseExpenses,
        db.expenseAllocations,
        db.stockMovements,
        db.inventoryValuations,
      ],
      async () => {
        await db.inventoryValuations.clear()
        await db.stockMovements.clear()
        await db.expenseAllocations.clear()
        await db.purchaseExpenses.clear()
        await db.purchaseLines.clear()
        await db.purchases.clear()
        await db.products.clear()
      },
    )
  })

  it('saves purchase lines, allocates costs, posts stock, and updates valuation atomically', async () => {
    await db.products.bulkAdd([
      makeProduct('product-a', 'Product A'),
      makeProduct('product-b', 'Product B'),
      makeProduct('product-c', 'Product C'),
    ])

    const input: PostPurchaseInput = {
      id: 'purchase-allocation-test',
      supplierName: 'Test Supplier',
      supplierInvoiceNumber: 'INV-ALLOC-001',
      purchaseDate: '2026-12-08',
      lines: [
        {
          id: 'line-a',
          productId: 'product-a',
          quantityPurchaseUnit: '1',
          unitPriceExcludingTax: '1000',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
        {
          id: 'line-b',
          productId: 'product-b',
          quantityPurchaseUnit: '1',
          unitPriceExcludingTax: '5000',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
        {
          id: 'line-c',
          productId: 'product-c',
          quantityPurchaseUnit: '1',
          unitPriceExcludingTax: '10000',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
      ],
      expenses: [
        {
          id: 'expense-transport',
          description: 'Transportation',
          amount: '1600.00',
          allocationMethod: 'purchase_value',
        },
      ],
    }

    const result = await postPurchase(input)

    expect(result.purchase.status).toBe('posted')
    expect(result.purchaseLines.map((line) => line.allocatedExpenseAmount)).toEqual([
      '100.00',
      '500.00',
      '1000.00',
    ])
    expect(result.purchaseLines.map((line) => line.landedCostTotal)).toEqual([
      '1100.00',
      '5500.00',
      '11000.00',
    ])
    expect(result.stockMovements.map((movement) => movement.quantityDelta)).toEqual([
      '1.000000',
      '1.000000',
      '1.000000',
    ])

    expect(await db.purchases.get(input.id)).toBeDefined()
    expect(await db.purchaseLines.count()).toBe(3)
    expect(await db.purchaseExpenses.count()).toBe(1)
    expect(await db.expenseAllocations.count()).toBe(3)
    expect(await db.stockMovements.count()).toBe(3)

    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      productId: 'product-a',
      inventoryValue: '1100.00',
      status: 'valued',
    })
    expect(await db.inventoryValuations.get('product-b')).toMatchObject({
      productId: 'product-b',
      inventoryValue: '5500.00',
      status: 'valued',
    })
    expect(await db.inventoryValuations.get('product-c')).toMatchObject({
      productId: 'product-c',
      inventoryValue: '11000.00',
      status: 'valued',
    })
  })

  it('does not duplicate a purchase or stock movements when its ID is reused', async () => {
    await db.products.add(makeProduct('product-a', 'Product A'))

    const input = makePurchase(
      'purchase-duplicate-test',
      'line-duplicate-test',
      'product-a',
    )

    await postPurchase(input)

    await expect(postPurchase(input)).rejects.toThrow(
      'This purchase ID has already been used.',
    )

    expect(await db.purchases.count()).toBe(1)
    expect(await db.purchaseLines.count()).toBe(1)
    expect(await db.stockMovements.count()).toBe(1)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '100.00',
      status: 'valued',
    })
  })

  it('derives weight and volume allocation bases from product measurements', async () => {
    const productA = {
      ...makeProduct('product-a', 'Product A'),
      weightPerPurchaseUnitKg: '2',
      volumePerPurchaseUnitL: '1',
    }
    const productB = {
      ...makeProduct('product-b', 'Product B'),
      weightPerPurchaseUnitKg: '1',
      volumePerPurchaseUnitL: '3',
    }
    await db.products.bulkAdd([productA, productB])

    await postPurchase({
      id: 'purchase-dimension-allocation-test',
      supplierName: 'Test Supplier',
      supplierInvoiceNumber: 'INV-DIM-001',
      purchaseDate: '2026-12-08',
      lines: [
        {
          id: 'line-a',
          productId: 'product-a',
          quantityPurchaseUnit: '2',
          unitPriceExcludingTax: '100',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
        {
          id: 'line-b',
          productId: 'product-b',
          quantityPurchaseUnit: '1',
          unitPriceExcludingTax: '100',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
      ],
      expenses: [
        {
          id: 'expense-weight',
          description: 'Weighted freight',
          amount: '100.00',
          allocationMethod: 'weight',
        },
        {
          id: 'expense-volume',
          description: 'Volumetric freight',
          amount: '40.00',
          allocationMethod: 'volume',
        },
      ],
    })

    const allocations = (await db.expenseAllocations.toArray()).sort(
      (a, b) =>
        a.purchaseExpenseId.localeCompare(b.purchaseExpenseId) ||
        a.purchaseLineId.localeCompare(b.purchaseLineId),
    )
    expect(allocations.map(({ purchaseExpenseId, purchaseLineId, basisValue, allocatedAmount }) => ({
      purchaseExpenseId,
      purchaseLineId,
      basisValue,
      allocatedAmount,
    }))).toEqual([
      {
        purchaseExpenseId: 'expense-volume',
        purchaseLineId: 'line-a',
        basisValue: '2.000000000000',
        allocatedAmount: '16.00',
      },
      {
        purchaseExpenseId: 'expense-volume',
        purchaseLineId: 'line-b',
        basisValue: '3.000000000000',
        allocatedAmount: '24.00',
      },
      {
        purchaseExpenseId: 'expense-weight',
        purchaseLineId: 'line-a',
        basisValue: '4.000000000000',
        allocatedAmount: '80.00',
      },
      {
        purchaseExpenseId: 'expense-weight',
        purchaseLineId: 'line-b',
        basisValue: '1.000000000000',
        allocatedAmount: '20.00',
      },
    ])
  })

  it('rejects dimension-based allocation when a product measurement is missing', async () => {
    await db.products.add(makeProduct('product-a', 'Product A'))

    const input = {
      ...makePurchase(
        'purchase-missing-dimension-test',
        'line-missing-dimension',
        'product-a',
      ),
      expenses: [
        {
          id: 'expense-weight-required',
          description: 'Freight',
          amount: '10.00',
          allocationMethod: 'weight' as const,
        },
      ],
    }

    await expect(postPurchase(input)).rejects.toThrow(
      'A weight basis is required for purchase line line-missing-dimension.',
    )
    expect(await db.purchases.get(input.id)).toBeUndefined()
    expect(await db.stockMovements.count()).toBe(0)
  })

  it('rolls back the purchase, stock movements, and valuation if saving a line fails', async () => {
    await db.products.add(makeProduct('product-a', 'Product A'))
    await db.purchaseLines.add(makeExistingPurchaseLine('line-collision'))

    const input = makePurchase(
      'purchase-rollback-test',
      'line-collision',
      'product-a',
    )

    await expect(postPurchase(input)).rejects.toThrow()

    expect(await db.purchases.get(input.id)).toBeUndefined()
    expect(await db.stockMovements.count()).toBe(0)
    expect(await db.purchaseLines.count()).toBe(1)
    expect(await db.purchaseLines.get('line-collision')).toBeDefined()
    expect(await db.inventoryValuations.get('product-a')).toBeUndefined()
  })
})