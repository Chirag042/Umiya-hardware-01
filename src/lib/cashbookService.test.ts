import { describe, expect, it } from 'vitest'
import { calculateCashbook } from './cashbookService'
import type { OperatingExpense } from '../types/operatingExpense'
import type { Purchase } from '../types/purchase'
import type { SalePayment, SaleRefund, SalesInvoice } from '../types/sales'
import type { Supplier, SupplierPayment } from '../types/supplier'

const invoice = (
  id: string,
  status: SalesInvoice['status'] = 'completed',
): SalesInvoice => ({
  id,
  receiptCode: `R-${id}`,
  invoiceMode: 'non_gst_receipt',
  status,
  subtotalBeforeDiscounts: '100.00',
  lineDiscountTotal: '0.00',
  subtotalAfterLineDiscounts: '100.00',
  invoiceDiscountTotal: '0.00',
  totalPayable: '100.00',
  amountPaid: '80.00',
  balanceDue: '20.00',
  totalCostOfGoods: '50.00',
  grossProfit: '50.00',
  customerName: 'Customer A',
  createdAt: '2026-03-10T09:00:00.000Z',
})

describe('cashbook aggregation', () => {
  it('combines recorded money movement and excludes void sales', () => {
    const activeInvoice = invoice('active')
    const voidInvoice = invoice('void', 'voided')
    const salePayment: SalePayment = {
      id: 'sale-payment',
      invoiceId: 'active',
      amount: '80.00',
      method: 'cash',
      createdAt: '2026-03-10T10:00:00.000Z',
    }
    const voidPayment = {
      ...salePayment,
      id: 'void-payment',
      invoiceId: 'void',
    }
    const refund: SaleRefund = {
      id: 'refund',
      saleId: 'active',
      returnId: 'return',
      amount: '10.00',
      method: 'upi',
      createdAt: '2026-03-11T10:00:00.000Z',
    }
    const supplier: Supplier = {
      id: 'supplier-a',
      name: 'Supplier A',
      normalizedName: 'supplier a',
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
    }
    const purchase: Purchase = {
      id: 'purchase-a',
      supplierId: supplier.id,
      supplierName: supplier.name,
      purchaseDate: '2026-03-09',
      status: 'posted',
      currency: 'INR',
      createdAt: '2026-03-09T10:00:00.000Z',
      updatedAt: '2026-03-09T10:00:00.000Z',
    }
    const supplierPayment: SupplierPayment = {
      id: 'supplier-payment',
      supplierId: supplier.id,
      purchaseId: purchase.id,
      amount: '30.00',
      method: 'bank_transfer',
      createdAt: '2026-03-12T10:00:00.000Z',
    }
    const expense: OperatingExpense = {
      id: 'electricity',
      expenseDate: '2026-03-12',
      category: 'utilities',
      description: 'Electricity',
      amount: '15.00',
      paymentMethod: 'upi',
      createdAt: '2026-03-12T08:00:00.000Z',
    }

    expect(
      calculateCashbook(
        {
          salePayments: [salePayment, voidPayment],
          saleRefunds: [refund],
          supplierPayments: [supplierPayment],
          operatingExpenses: [expense],
          invoices: [activeInvoice, voidInvoice],
          purchases: [purchase],
          suppliers: [supplier],
        },
        '2026-03-10',
        '2026-03-12',
      ),
    ).toEqual({
      totalReceived: '80.00',
      totalPaid: '55.00',
      netMovement: '25.00',
      transactionCount: 4,
      entries: [
        {
          id: 'supplier-payment:supplier-payment',
          date: '2026-03-12',
          timestamp: '2026-03-12T10:00:00.000Z',
          direction: 'out',
          category: 'supplier_payment',
          description: 'Supplier payment · Supplier A',
          reference: 'purchase-a',
          method: 'bank_transfer',
          amount: '30.00',
        },
        {
          id: 'operating-expense:electricity',
          date: '2026-03-12',
          timestamp: '2026-03-12T08:00:00.000Z',
          direction: 'out',
          category: 'operating_expense',
          description: 'Operating expense · Electricity',
          reference: 'utilities',
          method: 'upi',
          amount: '15.00',
        },
        {
          id: 'customer-refund:refund',
          date: '2026-03-11',
          timestamp: '2026-03-11T10:00:00.000Z',
          direction: 'out',
          category: 'customer_refund',
          description: 'Customer refund · Customer A',
          reference: 'R-active',
          method: 'upi',
          amount: '10.00',
        },
        {
          id: 'sale-payment:sale-payment',
          date: '2026-03-10',
          timestamp: '2026-03-10T10:00:00.000Z',
          direction: 'in',
          category: 'sale_payment',
          description: 'Sale payment · Customer A',
          reference: 'R-active',
          method: 'cash',
          amount: '80.00',
        },
      ],
    })
  })

  it('filters by local transaction date and ignores unposted supplier payments', () => {
    const activeInvoice = invoice('active')
    const unpostedPurchase: Purchase = {
      id: 'draft',
      supplierName: 'Supplier A',
      purchaseDate: '2026-03-10',
      status: 'draft',
      currency: 'INR',
      createdAt: '2026-03-10T00:00:00.000Z',
      updatedAt: '2026-03-10T00:00:00.000Z',
    }
    const payment: SupplierPayment = {
      id: 'draft-payment',
      supplierId: 'supplier-a',
      purchaseId: 'draft',
      amount: '5.00',
      method: 'cash',
      createdAt: '2026-03-10T10:00:00.000Z',
    }

    const result = calculateCashbook(
      {
        salePayments: [
          {
            id: 'outside-period',
            invoiceId: activeInvoice.id,
            amount: '20.00',
            method: 'cash',
            createdAt: new Date(2026, 2, 9, 23, 59).toISOString(),
          },
        ],
        saleRefunds: [],
        supplierPayments: [payment],
        operatingExpenses: [],
        invoices: [activeInvoice],
        purchases: [unpostedPurchase],
        suppliers: [],
      },
      '2026-03-10',
      '2026-03-10',
    )

    expect(result.totalReceived).toBe('0.00')
    expect(result.totalPaid).toBe('0.00')
    expect(result.transactionCount).toBe(0)
  })

  it('rejects invalid date ranges and invalid recorded amounts', () => {
    expect(() =>
      calculateCashbook(
        {
          salePayments: [],
          saleRefunds: [],
          supplierPayments: [],
          operatingExpenses: [],
          invoices: [],
          purchases: [],
          suppliers: [],
        },
        '2026-03-12',
        '2026-03-01',
      ),
    ).toThrow('Start date must be on or before end date.')

    expect(() =>
      calculateCashbook(
        {
          salePayments: [
            {
              id: 'bad',
              invoiceId: 'active',
              amount: 'NaN',
              method: 'cash',
              createdAt: '2026-03-10T10:00:00.000Z',
            },
          ],
          saleRefunds: [],
          supplierPayments: [],
          operatingExpenses: [],
          invoices: [invoice('active')],
          purchases: [],
          suppliers: [],
        },
        '2026-03-10',
        '2026-03-10',
      ),
    ).toThrow('Stored cashbook amount is invalid.')
  })
})
