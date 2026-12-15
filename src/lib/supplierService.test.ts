import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { postPurchase } from './purchaseService'
import {
  createSupplier,
  getSupplierLedger,
  recordSupplierPayment,
} from './supplierService'
import type { Product } from '../types/catalog'
import type { PostPurchaseInput } from './purchaseService'

function makeProduct(): Product {
  const now = new Date().toISOString()
  return {
    id: 'supplier-product',
    originalName: 'Supplier product',
    shopNameEn: 'Supplier product',
    shopNameGu: '',
    sku: 'supplier-product-SKU',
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

function makePurchase(id: string, supplierName: string): PostPurchaseInput {
  return {
    id,
    supplierName,
    supplierInvoiceNumber: `INV-${id}`,
    purchaseDate: '2026-12-10',
    lines: [
      {
        id: `line-${id}`,
        productId: 'supplier-product',
        quantityPurchaseUnit: '1',
        unitPriceExcludingTax: '100',
        purchaseTaxAmount: '18',
        recoverableTaxAmount: '18',
      },
    ],
    expenses: [
      {
        id: `freight-${id}`,
        description: 'Freight allocated to inventory',
        amount: '10',
        allocationMethod: 'equal',
      },
    ],
  }
}

describe('supplier accounts and payables', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      [
        db.suppliers,
        db.supplierPayments,
        db.purchases,
        db.purchaseLines,
        db.purchaseExpenses,
        db.expenseAllocations,
        db.stockMovements,
        db.inventoryValuations,
        db.products,
      ],
      async () => {
        await db.supplierPayments.clear()
        await db.suppliers.clear()
        await db.inventoryValuations.clear()
        await db.stockMovements.clear()
        await db.expenseAllocations.clear()
        await db.purchaseExpenses.clear()
        await db.purchaseLines.clear()
        await db.purchases.clear()
        await db.products.clear()
      },
    )
    await db.products.add(makeProduct())
  })

  it('creates suppliers with normalized-name uniqueness', async () => {
    const supplier = await createSupplier({
      name: '  ACME   Hardware ',
      phone: '  555-0101 ',
    })
    expect(supplier).toMatchObject({
      name: 'ACME Hardware',
      normalizedName: 'acme hardware',
      phone: '555-0101',
    })
    await expect(
      createSupplier({ name: 'acme hardware' }),
    ).rejects.toThrow('A supplier with this name already exists.')
    expect(await db.suppliers.count()).toBe(1)
  })

  it('links purchases and reconciles idempotent partial payments to supplier payables', async () => {
    const supplier = await createSupplier({ name: 'ACME Hardware' })
    const purchase = await postPurchase(makePurchase('supplier-purchase', ' acme   hardware '))
    expect(purchase.purchase.supplierId).toBe(supplier.id)

    const paymentInput = {
      id: 'supplier-payment-1',
      supplierId: supplier.id,
      purchaseId: purchase.purchase.id,
      amount: '20',
      method: 'bank_transfer' as const,
    }
    const result = await recordSupplierPayment(paymentInput)
    expect(result).toMatchObject({
      wasDuplicate: false,
      purchase: {
        invoiceTotal: '118.00',
        amountPaid: '20.00',
        balanceDue: '98.00',
      },
      payment: { amount: '20.00' },
    })

    const retry = await recordSupplierPayment(paymentInput)
    expect(retry.wasDuplicate).toBe(true)
    expect(await db.supplierPayments.count()).toBe(1)

    await expect(
      recordSupplierPayment({
        ...paymentInput,
        id: 'supplier-payment-over',
        amount: '98.01',
      }),
    ).rejects.toThrow('Payment amount cannot exceed the purchase balance due.')

    const ledger = await getSupplierLedger(supplier.id)
    expect(ledger).toMatchObject({
      totalPurchased: '118.00',
      totalPaid: '20.00',
      totalOutstanding: '98.00',
      purchases: [
        {
          invoiceTotal: '118.00',
          balanceDue: '98.00',
        },
      ],
    })
    expect(await db.inventoryValuations.get('supplier-product')).toMatchObject({
      inventoryValue: '110.00',
      status: 'valued',
    })
  })

  it('rejects payments for a different supplier or a reused payment ID with changed details', async () => {
    const supplier = await createSupplier({ name: 'Supplier One' })
    const otherSupplier = await createSupplier({ name: 'Supplier Two' })
    const purchase = await postPurchase(makePurchase('purchase-owner', 'Supplier One'))
    const input = {
      id: 'supplier-payment-safe',
      supplierId: supplier.id,
      purchaseId: purchase.purchase.id,
      amount: '10',
      method: 'cash' as const,
    }
    await recordSupplierPayment(input)

    await expect(
      recordSupplierPayment({ ...input, supplierId: otherSupplier.id }),
    ).rejects.toThrow('This payment ID already exists with different details.')
    await expect(
      recordSupplierPayment({
        ...input,
        id: 'wrong-supplier-payment',
        supplierId: otherSupplier.id,
      }),
    ).rejects.toThrow('Purchase invoice does not belong to this supplier.')
    expect(await db.supplierPayments.count()).toBe(1)
  })
})
