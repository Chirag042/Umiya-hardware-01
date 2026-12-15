import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { postSale, type PostSaleInput } from './salesService'
import type { Product, StockMovement } from '../types/catalog'
import type { InventoryValuation } from '../types/inventory'
import type { ProductPricingPolicy } from '../types/pricing'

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
    purchaseUnit: 'Piece',
    purchaseToStockFactor: '1',
    minimumStockQuantity: '0',
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  }
}

function makeStockMovement(
  id: string,
  productId: string,
  quantityDelta: string,
): StockMovement {
  const now = new Date().toISOString()

  return {
    id,
    productId,
    movementType: 'opening',
    quantityDelta,
    unit: 'Piece',
    reason: 'Opening stock',
    occurredAt: now,
    createdAt: now,
  }
}

function makeSale(id: string, lineId: string, productId: string): PostSaleInput {
  return {
    id,
    lines: [
      {
        id: lineId,
        productId,
        quantity: '2',
        unitPrice: '100.00',
        discount: { kind: 'percentage', value: '10' },
      },
    ],
    invoiceDiscount: { kind: 'percentage', value: '10' },
    amountPaid: '50.00',
    paymentMethod: 'cash',
  }
}

async function addValuedProduct(
  id = 'product-a',
  stockQuantity = '5',
  inventoryValue = '500.00',
) {
  await db.products.add(makeProduct(id, 'Product A'))
  await db.stockMovements.add(
    makeStockMovement(`opening-${id}`, id, stockQuantity),
  )
  await db.inventoryValuations.add({
    productId: id,
    inventoryValue,
    status: 'valued',
    updatedAt: new Date().toISOString(),
  })
}

describe('postSale', () => {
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
  })

  it('posts the receipt, payment, stock issue, and valuation update atomically', async () => {
    await addValuedProduct()
    const input = makeSale('sale-success', 'sale-line-success', 'product-a')

    const result = await postSale(input)

    expect(result.invoice).toMatchObject({
      status: 'completed',
      invoiceMode: 'non_gst_receipt',
      subtotalBeforeDiscounts: '200.00',
      lineDiscountTotal: '20.00',
      invoiceDiscountTotal: '18.00',
      totalPayable: '162.00',
      amountPaid: '50.00',
      balanceDue: '112.00',
      totalCostOfGoods: '200.00',
    })
    expect(result.lines[0]).toMatchObject({
      productId: 'product-a',
      quantity: '2.000000',
      netAmount: '162.00',
      costOfGoods: '200.00',
    })
    expect(result.payment).toMatchObject({
      invoiceId: input.id,
      amount: '50.00',
      method: 'cash',
    })
    expect(result.stockMovements[0]).toMatchObject({
      movementType: 'sale',
      quantityDelta: '-2.000000',
      referenceType: 'sales_invoice',
      referenceId: input.id,
    })
    expect(await db.salesInvoices.get(input.id)).toBeDefined()
    expect(await db.salesLines.count()).toBe(1)
    expect(await db.salePayments.count()).toBe(1)
    expect(await db.stockMovements.count()).toBe(2)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '300.00',
      status: 'valued',
    })
  })

  it('does not create a payment ledger entry for zero amount paid', async () => {
    await addValuedProduct()
    const input = makeSale('sale-unpaid', 'sale-line-unpaid', 'product-a')
    input.amountPaid = '0.00'
    input.paymentMethod = undefined

    const result = await postSale(input)

    expect(result.payment).toBeUndefined()
    expect(result.invoice.amountPaid).toBe('0.00')
    expect(result.invoice.balanceDue).toBe('162.00')
    expect(await db.salePayments.count()).toBe(0)
  })

  it('rejects reusing a sale ID without issuing stock twice', async () => {
    await addValuedProduct()
    const input = makeSale('sale-idempotency', 'sale-line-idempotency', 'product-a')

    await postSale(input)
    await expect(postSale(input)).rejects.toThrow(
      'This sale ID has already been used.',
    )

    expect(await db.salesInvoices.count()).toBe(1)
    expect(await db.salesLines.count()).toBe(1)
    expect(await db.stockMovements.count()).toBe(2)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '300.00',
      status: 'valued',
    })
  })

  it('rejects insufficient stock without writing sale records', async () => {
    await addValuedProduct('product-a', '1', '100.00')

    await expect(
      postSale(makeSale('sale-shortage', 'sale-line-shortage', 'product-a')),
    ).rejects.toThrow('Issued quantity exceeds available stock.')

    expect(await db.salesInvoices.count()).toBe(0)
    expect(await db.salesLines.count()).toBe(0)
    expect(await db.salePayments.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(1)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '100.00',
      status: 'valued',
    })
  })

  it('blocks unvalued stock and products without a valuation record', async () => {
    await db.products.add(makeProduct('product-a', 'Product A'))
    await db.stockMovements.add(makeStockMovement('opening-a', 'product-a', '5'))
    await db.inventoryValuations.add({
      productId: 'product-a',
      inventoryValue: '0.00',
      status: 'unvalued',
      updatedAt: new Date().toISOString(),
    } satisfies InventoryValuation)

    await expect(
      postSale(makeSale('sale-unvalued', 'sale-line-unvalued', 'product-a')),
    ).rejects.toThrow('This product has unvalued stock.')
    expect(await db.salesInvoices.count()).toBe(0)

    await db.inventoryValuations.clear()
    await expect(
      postSale(makeSale('sale-missing-value', 'sale-line-missing-value', 'product-a')),
    ).rejects.toThrow('This product has stock but no valuation record.')
    expect(await db.salesInvoices.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(1)
  })

  it('enforces a configured minimum selling price', async () => {
    await addValuedProduct()
    await db.pricingPolicies.add({
      productId: 'product-a',
      targetKind: 'gross_margin',
      targetValue: '20',
      minimumSellingPrice: '110.00',
      updatedAt: new Date().toISOString(),
    } satisfies ProductPricingPolicy)

    await expect(
      postSale(makeSale('sale-below-minimum', 'sale-line-below-minimum', 'product-a')),
    ).rejects.toThrow('below its minimum price')
    expect(await db.salesInvoices.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(1)
  })

  it('rejects missing and archived products', async () => {
    const archivedProduct = makeProduct('product-archived', 'Archived product')
    archivedProduct.isArchived = true
    await db.products.add(archivedProduct)
    await addValuedProduct('product-a')

    await expect(
      postSale(makeSale('sale-missing-product', 'line-missing', 'missing-product')),
    ).rejects.toThrow('A selected product is missing or archived.')
    await expect(
      postSale(
        makeSale('sale-archived-product', 'line-archived', 'product-archived'),
      ),
    ).rejects.toThrow('A selected product is missing or archived.')

    expect(await db.salesInvoices.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(1)
  })

  it('rolls back all writes when a sale line cannot be inserted', async () => {
    await addValuedProduct()
    await db.salesLines.add({
      id: 'existing-line-id',
      invoiceId: 'existing-invoice',
      productId: 'product-a',
      productNameSnapshot: 'Existing product',
      skuSnapshot: 'SKU',
      quantity: '1.000000',
      unitSnapshot: 'Piece',
      unitPrice: '1.00',
      grossAmount: '1.00',
      lineDiscount: '0.00',
      invoiceDiscountShare: '0.00',
      netAmount: '1.00',
      unitCostSnapshot: '1.000000',
      costOfGoods: '1.00',
      grossProfit: '0.00',
    })

    const input = makeSale('sale-rollback', 'existing-line-id', 'product-a')
    await expect(postSale(input)).rejects.toThrow()

    expect(await db.salesInvoices.get(input.id)).toBeUndefined()
    expect(await db.salesLines.count()).toBe(1)
    expect(await db.salePayments.count()).toBe(0)
    expect(await db.stockMovements.count()).toBe(1)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '500.00',
      status: 'valued',
    })
  })
})
