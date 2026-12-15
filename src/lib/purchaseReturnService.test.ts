import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { postPurchase } from './purchaseService'
import { postPurchaseReturn } from './purchaseReturnService'
import { getSupplierLedger, recordSupplierPayment } from './supplierService'
import type { Product } from '../types/catalog'

function makeProduct(): Product {
  const now = new Date().toISOString()
  return {
    id: 'return-product',
    originalName: 'Return Product',
    shopNameEn: 'Return Product',
    shopNameGu: '',
    sku: 'RETURN-SKU',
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

describe('purchase returns and supplier credits', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      db.tables,
      async () => {
        for (const table of db.tables) await table.clear()
      },
    )
    await db.products.add(makeProduct())
  })

  it('posts a partial purchase return atomically and records an idempotent supplier credit', async () => {
    const purchase = await postPurchase({
      id: 'purchase-return-parent',
      supplierName: 'Return Supplier',
      supplierInvoiceNumber: 'RET-INV-1',
      purchaseDate: '2026-12-15',
      lines: [
        {
          id: 'purchase-return-line',
          productId: 'return-product',
          quantityPurchaseUnit: '2',
          unitPriceExcludingTax: '100',
          purchaseTaxAmount: '36',
          recoverableTaxAmount: '36',
        },
      ],
      expenses: [],
    })

    const result = await postPurchaseReturn({
      id: 'purchase-return-1',
      purchaseId: purchase.purchase.id,
      reason: 'Damaged on arrival',
      lines: [{ purchaseLineId: 'purchase-return-line', quantity: '1' }],
    })
    expect(result.wasDuplicate).toBe(false)
    expect(result.purchaseReturn).toMatchObject({
      creditAmount: '100.00',
      costRemoved: '100.00',
    })
    expect(await db.stockMovements.where('referenceId').equals('purchase-return-1').count())
      .toBe(1)

    const valuation = await db.inventoryValuations.get('return-product')
    expect(valuation).toMatchObject({
      inventoryValue: '100.00',
      status: 'valued',
    })

    const retry = await postPurchaseReturn({
      id: 'purchase-return-1',
      purchaseId: purchase.purchase.id,
      reason: 'Damaged on arrival',
      lines: [{ purchaseLineId: 'purchase-return-line', quantity: '1' }],
    })
    expect(retry.wasDuplicate).toBe(true)
    expect(await db.purchaseReturns.count()).toBe(1)
    expect(await db.supplierCredits.count()).toBe(1)

    await expect(
      postPurchaseReturn({
        id: 'purchase-return-2',
        purchaseId: purchase.purchase.id,
        reason: 'More returns',
        lines: [{ purchaseLineId: 'purchase-return-line', quantity: '1.000001' }],
      }),
    ).rejects.toThrow('Return quantity cannot exceed')

    const supplierId = purchase.purchase.supplierId ?? ''
    const ledger = await getSupplierLedger(supplierId)
    expect(ledger.totalPurchased).toBe('136.00')
    expect(ledger.totalOutstanding).toBe('136.00')
  })

  it('rejects returns after supplier payment and never allows an over-credit', async () => {
    const purchase = await postPurchase({
      id: 'purchase-paid-return',
      supplierName: 'Paid Supplier',
      supplierInvoiceNumber: 'PAID-1',
      purchaseDate: '2026-12-15',
      lines: [
        {
          id: 'paid-return-line',
          productId: 'return-product',
          quantityPurchaseUnit: '1',
          unitPriceExcludingTax: '50',
          purchaseTaxAmount: '0',
          recoverableTaxAmount: '0',
        },
      ],
      expenses: [],
    })

    await recordSupplierPayment({
      id: 'paid-supplier-payment',
      supplierId: purchase.purchase.supplierId ?? '',
      purchaseId: purchase.purchase.id,
      amount: '50',
      method: 'cash',
    })

    await postPurchaseReturn({
      id: 'paid-purchase-return',
      purchaseId: purchase.purchase.id,
      reason: 'Wrong item',
      lines: [{ purchaseLineId: 'paid-return-line', quantity: '1' }],
    })

    const ledger = await getSupplierLedger(purchase.purchase.supplierId ?? '')
    expect(ledger.totalOutstanding).toBe('0.00')
  })
})
