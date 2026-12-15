import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import { collectCustomerPayment, createCustomer, getCustomerLedger } from './customerService'
import { postSaleReturn } from './salesReturnService'
import { postSale } from './salesService'
import type { Product, StockMovement } from '../types/catalog'
import type { PostSaleInput } from './salesService'

function makeProduct(): Product {
  const now = new Date().toISOString()

  return {
    id: 'product-a',
    originalName: 'Product A',
    shopNameEn: 'Product A',
    shopNameGu: '',
    sku: 'product-a-SKU',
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

function makeOpeningMovement(): StockMovement {
  const now = new Date().toISOString()

  return {
    id: 'opening-stock',
    productId: 'product-a',
    movementType: 'opening',
    quantityDelta: '2',
    unit: 'Piece',
    reason: 'Opening stock',
    occurredAt: now,
    createdAt: now,
  }
}

function makeSale(customerId: string): PostSaleInput {
  return {
    id: 'customer-sale',
    customerId,
    lines: [
      {
        id: 'customer-sale-line',
        productId: 'product-a',
        quantity: '1',
        unitPrice: '100.00',
        discount: { kind: 'none' },
      },
    ],
    invoiceDiscount: { kind: 'none' },
    amountPaid: '20.00',
    paymentMethod: 'cash',
  }
}

describe('customer accounts and receivables', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      [
        db.customers,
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
      ],
      async () => {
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
        await db.customers.clear()
      },
    )
    await db.products.add(makeProduct())
    await db.stockMovements.add(makeOpeningMovement())
    await db.inventoryValuations.add({
      productId: 'product-a',
      inventoryValue: '100.00',
      status: 'valued',
      updatedAt: new Date().toISOString(),
    })
  })

  it('creates customer accounts and rejects duplicate normalized phone numbers', async () => {
    const customer = await createCustomer({
      name: '  Ada   Patel ',
      phone: '+1 (555) 123-4567',
    })

    expect(customer).toMatchObject({
      name: 'Ada Patel',
      normalizedName: 'ada patel',
      normalizedPhone: '15551234567',
    })
    await expect(
      createCustomer({ name: 'Another name', phone: '1-555-123-4567' }),
    ).rejects.toThrow('A customer with this phone number already exists.')
    expect(await db.customers.count()).toBe(1)
  })

  it('collects a later payment once and preserves sale value, cost, and stock', async () => {
    const customer = await createCustomer({
      name: 'Ada Patel',
      phone: '5551234567',
    })
    const sale = await postSale(makeSale(customer.id))
    const paymentInput = {
      id: 'later-payment-a',
      customerId: customer.id,
      invoiceId: sale.invoice.id,
      amount: '30.00',
      method: 'upi' as const,
    }

    const result = await collectCustomerPayment(paymentInput)

    expect(result).toMatchObject({
      wasDuplicate: false,
      invoice: {
        totalPayable: '100.00',
        amountPaid: '50.00',
        balanceDue: '50.00',
        totalCostOfGoods: '50.00',
        grossProfit: '50.00',
      },
      payment: {
        invoiceId: 'customer-sale',
        amount: '30.00',
        method: 'upi',
      },
    })
    expect(await db.salePayments.count()).toBe(2)
    expect(await db.stockMovements.count()).toBe(2)
    expect(await db.inventoryValuations.get('product-a')).toMatchObject({
      inventoryValue: '50.00',
      status: 'valued',
    })
    expect(await db.salesLines.get('customer-sale-line')).toMatchObject({
      costOfGoods: '50.00',
      grossProfit: '50.00',
    })

    const retry = await collectCustomerPayment(paymentInput)
    expect(retry.wasDuplicate).toBe(true)
    expect(retry.invoice.amountPaid).toBe('50.00')
    expect(await db.salePayments.count()).toBe(2)

    await expect(
      collectCustomerPayment({
        ...paymentInput,
        id: 'later-payment-overpay',
        amount: '50.01',
      }),
    ).rejects.toThrow('Payment amount cannot exceed the outstanding balance.')

    const ledger = await getCustomerLedger(customer.id)
    expect(ledger.totalOutstanding).toBe('50.00')
    expect(ledger.invoices).toHaveLength(1)
    expect(ledger.payments).toHaveLength(2)
  })

  it('creates and links an account when a named customer buys at POS', async () => {
    const sale = await postSale({
      ...makeSale(''),
      id: 'sale-auto-customer',
      customerId: undefined,
      customerName: 'Priya Shah',
      customerPhone: '555 765 4321',
      amountPaid: '0.00',
      paymentMethod: undefined,
    })

    const customer = await db.customers.get(sale.invoice.customerId ?? '')
    expect(customer).toMatchObject({
      name: 'Priya Shah',
      normalizedPhone: '5557654321',
    })
    expect(sale.invoice).toMatchObject({
      customerName: 'Priya Shah',
      customerPhone: '555 765 4321',
      balanceDue: '100.00',
    })
    expect(await getCustomerLedger(customer?.id ?? '')).toMatchObject({
      totalOutstanding: '100.00',
      invoices: [expect.objectContaining({ id: sale.invoice.id })],
    })
  })

  it('reconciles collection after a partial return without changing original costs', async () => {
    const customer = await createCustomer({ name: 'Jordan Lee' })
    const sale = await postSale(makeSale(customer.id))

    const firstReturn = await postSaleReturn({
      id: 'customer-sale-return-1',
      saleId: sale.invoice.id,
      reason: 'One unit returned',
      lines: [{ saleLineId: 'customer-sale-line', quantity: '0.5' }],
    })
    expect(firstReturn.invoice).toMatchObject({
      returnedAmount: '50.00',
      balanceDue: '30.00',
      totalCostOfGoods: '50.00',
      grossProfit: '50.00',
    })

    const payment = await collectCustomerPayment({
      id: 'customer-sale-later-payment',
      customerId: customer.id,
      invoiceId: sale.invoice.id,
      amount: '30.00',
      method: 'card',
    })
    expect(payment.invoice).toMatchObject({
      amountPaid: '50.00',
      balanceDue: '0.00',
      totalCostOfGoods: '50.00',
      grossProfit: '50.00',
    })

    const finalReturn = await postSaleReturn({
      id: 'customer-sale-return-2',
      saleId: sale.invoice.id,
      reason: 'Remaining item returned',
      lines: [{ saleLineId: 'customer-sale-line', quantity: '0.5' }],
      refundMethod: 'cash',
    })
    expect(finalReturn.invoice).toMatchObject({
      status: 'returned',
      returnedAmount: '100.00',
      refundedAmount: '50.00',
      balanceDue: '0.00',
      totalCostOfGoods: '50.00',
      grossProfit: '50.00',
    })

    const ledger = await getCustomerLedger(customer.id)
    expect(ledger.totalOutstanding).toBe('0.00')
    expect(ledger.payments).toHaveLength(2)
    expect(ledger.refunds).toHaveLength(1)
  })
})
