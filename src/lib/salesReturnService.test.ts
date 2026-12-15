import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { postSale } from './salesService'
import { postSaleReturn } from './salesReturnService'
import type { Product, StockMovement } from '../types/catalog'
import type { PostSaleInput } from './salesService'
import type { PostSaleReturnInput } from './salesReturnService'

function makeProduct(id: string): Product {
  const now = new Date().toISOString()

  return {
    id,
    originalName: 'Product A',
    shopNameEn: 'Product A',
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

function makeOpeningMovement(productId: string): StockMovement {
  const now = new Date().toISOString()

  return {
    id: 'opening-stock',
    productId,
    movementType: 'opening',
    quantityDelta: '5',
    unit: 'Piece',
    reason: 'Opening stock',
    occurredAt: now,
    createdAt: now,
  }
}

function makeSale(): PostSaleInput {
  return {
    id: 'sale-with-return',
    customerName: 'Test customer',
    lines: [
      {
        id: 'sale-line-a',
        productId: 'product-a',
        quantity: '2',
        unitPrice: '100',
        discount: { kind: 'percentage', value: '10' },
      },
    ],
    invoiceDiscount: { kind: 'percentage', value: '10' },
    amountPaid: '50',
    paymentMethod: 'cash',
  }
}

describe('postSaleReturn', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      [
        db.products,
        db.pricingPolicies,
        db.inventoryValuations,
        db.stockMovements,
        db.salesInvoices,
        db.salesLines,
        db.salePayments,
        db.saleReturns,
        db.saleReturnLines,
        db.saleRefunds,
        db.customers,
      ],
      async () => {
        await db.customers.clear()
        await db.saleRefunds.clear()
        await db.saleReturnLines.clear()
        await db.saleReturns.clear()
        await db.salePayments.clear()
        await db.salesLines.clear()
        await db.salesInvoices.clear()
        await db.stockMovements.clear()
        await db.inventoryValuations.clear()
        await db.pricingPolicies.clear()
        await db.products.clear()
      },
    )
    await db.products.add(makeProduct('product-a'))
    await db.stockMovements.add(makeOpeningMovement('product-a'))
    await db.inventoryValuations.add({
      productId: 'product-a',
      inventoryValue: '500.00',
      status: 'valued',
      updatedAt: new Date().toISOString(),
    })
    await postSale(makeSale())
  })

  it('restores partial returns and refunds only paid value after returns', async () => {
    const firstReturn: PostSaleReturnInput = {
      id: 'return-first',
      saleId: 'sale-with-return',
      reason: 'Wrong size',
      lines: [{ saleLineId: 'sale-line-a', quantity: '1' }],
    }

    const first = await postSaleReturn(firstReturn)

    expect(first.saleReturn).toMatchObject({
      returnAmount: '81.00',
      refundAmount: '0.00',
    })
    expect(first.invoice).toMatchObject({
      status: 'partially_returned',
      returnedAmount: '81.00',
      refundedAmount: '0.00',
      balanceDue: '31.00',
    })
    expect(first.stockMovements[0]).toMatchObject({
      movementType: 'sale_return',
      quantityDelta: '1.000000',
      referenceType: 'sales_return',
      referenceId: 'return-first',
    })
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '400.00',
      status: 'valued',
    })
    expect(await db.saleRefunds.count()).toBe(0)

    const second = await postSaleReturn({
      id: 'return-final',
      saleId: 'sale-with-return',
      reason: 'Return remaining item',
      lines: [{ saleLineId: 'sale-line-a', quantity: '1' }],
      refundMethod: 'cash',
    })

    expect(second.saleReturn).toMatchObject({
      returnAmount: '81.00',
      refundAmount: '50.00',
    })
    expect(second.refund).toMatchObject({
      saleId: 'sale-with-return',
      returnId: 'return-final',
      amount: '50.00',
      method: 'cash',
    })
    expect(second.invoice).toMatchObject({
      status: 'returned',
      returnedAmount: '162.00',
      refundedAmount: '50.00',
      balanceDue: '0.00',
    })
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '500.00',
      status: 'valued',
    })
    expect(await db.saleReturns.count()).toBe(2)
    expect(await db.saleReturnLines.count()).toBe(2)
    expect(await db.saleRefunds.count()).toBe(1)
    expect(await db.stockMovements.count()).toBe(4)

    await expect(postSaleReturn(firstReturn)).rejects.toThrow(
      'This return ID has already been used.',
    )
    expect(await db.saleReturnLines.count()).toBe(2)
    expect(await db.stockMovements.count()).toBe(4)
  })

  it('requires a refund method and leaves the sale unchanged if it is missing', async () => {
    const input: PostSaleReturnInput = {
      id: 'return-needs-method',
      saleId: 'sale-with-return',
      reason: 'Customer changed their mind',
      lines: [{ saleLineId: 'sale-line-a', quantity: '2' }],
    }

    await expect(postSaleReturn(input)).rejects.toThrow(
      'Select a refund method for the amount due back.',
    )
    expect(await db.saleReturns.count()).toBe(0)
    expect(await db.saleReturnLines.count()).toBe(0)
    expect(await db.saleRefunds.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(2)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '300.00',
      status: 'valued',
    })
    expect(await db.salesInvoices.get('sale-with-return')).toMatchObject({
      status: 'completed',
      returnedAmount: '0.00',
      refundedAmount: '0.00',
      balanceDue: '112.00',
    })
  })

  it('rejects quantities beyond the remaining sold quantity without writes', async () => {
    await postSaleReturn({
      id: 'return-first',
      saleId: 'sale-with-return',
      reason: 'Partial return',
      lines: [{ saleLineId: 'sale-line-a', quantity: '1.5' }],
      refundMethod: 'cash',
    })

    await expect(
      postSaleReturn({
        id: 'return-too-much',
        saleId: 'sale-with-return',
        reason: 'Too many items',
        lines: [{ saleLineId: 'sale-line-a', quantity: '0.6' }],
      }),
    ).rejects.toThrow('Return quantity exceeds the remaining quantity')

    expect(await db.saleReturns.count()).toBe(1)
    expect(await db.saleRefunds.count()).toBe(1)
    expect(await db.stockMovements.count()).toBe(3)
  })

  it('rejects returns if the product stock unit changed after the sale', async () => {
    await db.products.update('product-a', { stockUnit: 'Metre' })

    await expect(
      postSaleReturn({
        id: 'return-unit-changed',
        saleId: 'sale-with-return',
        reason: 'Unit mismatch',
        lines: [{ saleLineId: 'sale-line-a', quantity: '1' }],
      }),
    ).rejects.toThrow('Stock unit for Product A changed after the sale')

    expect(await db.saleReturns.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(2)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '300.00',
      status: 'valued',
    })
  })

  it('rolls back earlier stock restoration when a later item cannot be valued', async () => {
    await db.products.add(makeProduct('product-b'))
    await db.stockMovements.add({
      ...makeOpeningMovement('product-b'),
      id: 'opening-stock-b',
    })
    await db.inventoryValuations.add({
      productId: 'product-b',
      inventoryValue: '500.00',
      status: 'valued',
      updatedAt: new Date().toISOString(),
    })

    await postSale({
      id: 'sale-two-products',
      lines: [
        {
          id: 'sale-line-a-second',
          productId: 'product-a',
          quantity: '1',
          unitPrice: '10',
          discount: { kind: 'none' },
        },
        {
          id: 'sale-line-b',
          productId: 'product-b',
          quantity: '1',
          unitPrice: '10',
          discount: { kind: 'none' },
        },
      ],
      invoiceDiscount: { kind: 'none' },
      amountPaid: '0',
    })
    await db.inventoryValuations.put({
      productId: 'product-b',
      inventoryValue: '0.00',
      status: 'unvalued',
      updatedAt: new Date().toISOString(),
    })

    await expect(
      postSaleReturn({
        id: 'return-two-products',
        saleId: 'sale-two-products',
        reason: 'Value integrity test',
        lines: [
          { saleLineId: 'sale-line-a-second', quantity: '1' },
          { saleLineId: 'sale-line-b', quantity: '1' },
        ],
      }),
    ).rejects.toThrow('Assign an opening value before valuing additional stock.')

    expect(await db.saleReturns.count()).toBe(0)
    expect(await db.saleReturnLines.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(5)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '200.00',
      status: 'valued',
    })
    expect(await db.salesInvoices.get('sale-two-products')).toMatchObject({
      status: 'completed',
      returnedAmount: '0.00',
      refundedAmount: '0.00',
    })
  })
})
