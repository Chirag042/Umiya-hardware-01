import { describe, expect, it } from 'vitest'
import { calculateSalesReport } from './salesReport'
import type {
  SalePayment,
  SaleRefund,
  SaleReturn,
  SaleReturnLine,
  SalesInvoice,
  SalesLine,
} from '../types/sales'
import type { OperatingExpense } from '../types/operatingExpense'

const invoice = (
  id: string,
  status: SalesInvoice['status'] = 'completed',
): SalesInvoice => ({
  id,
  receiptCode: id,
  invoiceMode: 'non_gst_receipt',
  status,
  subtotalBeforeDiscounts: '100.00',
  lineDiscountTotal: '5.00',
  subtotalAfterLineDiscounts: '95.00',
  invoiceDiscountTotal: '5.00',
  totalPayable: '90.00',
  amountPaid: '30.00',
  balanceDue: '60.00',
  totalCostOfGoods: '40.00',
  grossProfit: '50.00',
  createdAt: '2026-01-15T10:00:00.000Z',
})

const line = (
  invoiceId: string,
  productId: string,
  amount: string,
  quantity: string,
): SalesLine => ({
  id: `${invoiceId}-${productId}`,
  invoiceId,
  productId,
  productNameSnapshot: productId,
  skuSnapshot: `${productId}-sku`,
  quantity,
  unitSnapshot: 'Piece',
  unitPrice: amount,
  grossAmount: amount,
  lineDiscount: '0.00',
  invoiceDiscountShare: '0.00',
  netAmount: amount,
  unitCostSnapshot: '0.000000',
  costOfGoods: '0.00',
  grossProfit: amount,
})

describe('sales report aggregation', () => {
  it('summarizes valid receipts and transaction ledgers without double-counting void sales', () => {
    const activeInvoice = invoice('active')
    const voidInvoice = invoice('void', 'voided')
    const payment: SalePayment = {
      id: 'payment',
      invoiceId: 'active',
      amount: '20.00',
      method: 'cash',
      createdAt: '2026-01-16T10:00:00.000Z',
    }
    const voidPayment = { ...payment, id: 'void-payment', invoiceId: 'void' }
    const saleReturn: SaleReturn = {
      id: 'return',
      saleId: 'active',
      reason: 'Damaged',
      returnAmount: '10.00',
      refundAmount: '5.00',
      createdAt: '2026-01-17T10:00:00.000Z',
    }
    const refund: SaleRefund = {
      id: 'refund',
      saleId: 'active',
      returnId: 'return',
      amount: '5.00',
      method: 'cash',
      createdAt: '2026-01-17T10:00:00.000Z',
    }
    const returnLine: SaleReturnLine = {
      id: 'return-line',
      returnId: 'return',
      saleLineId: 'active-hammer',
      productId: 'hammer',
      productNameSnapshot: 'hammer',
      skuSnapshot: 'hammer-sku',
      quantity: '0.5',
      unitSnapshot: 'Piece',
      returnAmount: '10.00',
      costReturned: '4.00',
    }
    const expense: OperatingExpense = {
      id: 'rent',
      expenseDate: '2026-01-17',
      category: 'rent',
      description: 'Shop rent',
      amount: '12.50',
      paymentMethod: 'cash',
      createdAt: '2026-01-17T10:00:00.000Z',
    }

    expect(
      calculateSalesReport({
        periodInvoices: [activeInvoice, voidInvoice],
        periodLines: [
          line('active', 'hammer', '50.00', '2'),
          line('void', 'screw', '90.00', '1'),
        ],
        periodPayments: [payment, voidPayment],
        periodReturns: [saleReturn],
        periodReturnLines: [returnLine],
        periodRefunds: [refund],
        periodExpenses: [expense],
        allInvoices: [activeInvoice, voidInvoice],
      }),
    ).toEqual({
      invoiceCount: 1,
      salesTotal: '90.00',
      discountTotal: '10.00',
      grossProfitBeforeReturns: '50.00',
      collectionsTotal: '20.00',
      returnsTotal: '10.00',
      returnedStockCost: '4.00',
      refundsTotal: '5.00',
      operatingExpensesTotal: '12.50',
      grossProfitAfterReturns: '44.00',
      netOperatingResult: '31.50',
      currentOutstanding: '60.00',
      topProducts: [
        {
          productId: 'hammer',
          name: 'hammer',
          sku: 'hammer-sku',
          quantity: '2.000000',
          salesAmount: '50.00',
        },
      ],
    })
  })

  it('sums current outstanding across invoices beyond the selected period', () => {
    const current = invoice('current')
    const older = { ...invoice('older'), balanceDue: '15.25' }

    expect(
      calculateSalesReport({
        periodInvoices: [current],
        periodLines: [],
        periodPayments: [],
        periodReturns: [],
        periodReturnLines: [],
        periodRefunds: [],
        periodExpenses: [],
        allInvoices: [current, older],
      }).currentOutstanding,
    ).toBe('75.25')
  })

  it('rejects malformed stored amounts instead of displaying a false report', () => {
    const invalid = { ...invoice('bad'), totalPayable: 'NaN' }

    expect(() =>
      calculateSalesReport({
        periodInvoices: [invalid],
        periodLines: [],
        periodPayments: [],
        periodReturns: [],
        periodReturnLines: [],
        periodRefunds: [],
        periodExpenses: [],
        allInvoices: [invalid],
      }),
    ).toThrow('Stored invoice total is invalid.')
  })
})
