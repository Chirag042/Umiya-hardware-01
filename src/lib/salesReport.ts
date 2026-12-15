import Decimal from 'decimal.js'
import { db } from './localDb'
import type {
  SalePayment,
  SaleRefund,
  SaleReturn,
  SaleReturnLine,
  SalesInvoice,
  SalesLine,
} from '../types/sales'
import type { OperatingExpense } from '../types/operatingExpense'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const moneyPattern = /^-?\d+(?:\.\d{1,2})?$/
const datePattern = /^\d{4}-\d{2}-\d{2}$/

function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export interface TopSellingProduct {
  productId: string
  name: string
  sku: string
  quantity: string
  salesAmount: string
}

export interface SalesReport {
  invoiceCount: number
  salesTotal: string
  discountTotal: string
  grossProfitBeforeReturns: string
  collectionsTotal: string
  returnsTotal: string
  returnedStockCost: string
  refundsTotal: string
  operatingExpensesTotal: string
  grossProfitAfterReturns: string
  netOperatingResult: string
  currentOutstanding: string
  topProducts: TopSellingProduct[]
}

interface SalesReportRecords {
  periodInvoices: SalesInvoice[]
  periodLines: SalesLine[]
  periodPayments: SalePayment[]
  periodReturns: SaleReturn[]
  periodReturnLines: SaleReturnLine[]
  periodRefunds: SaleRefund[]
  periodExpenses: OperatingExpense[]
  allInvoices: SalesInvoice[]
}

function parseMoney(value: string, fieldName: string): Decimal {
  const clean = value.trim()
  if (!moneyPattern.test(clean)) {
    throw new Error(`Stored ${fieldName} is invalid.`)
  }

  const amount = new Amount(clean)
  if (!amount.isFinite()) {
    throw new Error(`Stored ${fieldName} is invalid.`)
  }
  return amount
}

function sumMoney(values: string[], fieldName: string): Decimal {
  return values.reduce(
    (total, value) => total.plus(parseMoney(value, fieldName)),
    new Amount(0),
  )
}

function toLocalDateBounds(
  startDate: string,
  endDate: string,
): { start: string; end: string } {
  if (!datePattern.test(startDate) || !datePattern.test(endDate)) {
    throw new Error('Choose a valid start and end date.')
  }

  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T00:00:00`)
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    formatLocalDate(start) !== startDate ||
    formatLocalDate(end) !== endDate
  ) {
    throw new Error('Choose a valid start and end date.')
  }
  if (start > end) {
    throw new Error('Start date must be on or before end date.')
  }

  end.setDate(end.getDate() + 1)
  return { start: start.toISOString(), end: end.toISOString() }
}

export function calculateSalesReport(records: SalesReportRecords): SalesReport {
  const activeInvoices = records.periodInvoices.filter(
    (invoice) => invoice.status !== 'voided',
  )
  const activeInvoiceIds = new Set(activeInvoices.map((invoice) => invoice.id))
  const activeInvoiceById = new Map(
    records.allInvoices.map((invoice) => [invoice.id, invoice]),
  )
  const lines = records.periodLines.filter((line) =>
    activeInvoiceIds.has(line.invoiceId),
  )
  const payments = records.periodPayments.filter(
    (payment) => activeInvoiceById.get(payment.invoiceId)?.status !== 'voided',
  )
  const returns = records.periodReturns.filter(
    (saleReturn) => activeInvoiceById.get(saleReturn.saleId)?.status !== 'voided',
  )
  const refunds = records.periodRefunds.filter(
    (refund) => activeInvoiceById.get(refund.saleId)?.status !== 'voided',
  )
  const activeReturnIds = new Set(returns.map((saleReturn) => saleReturn.id))
  const returnLines = records.periodReturnLines.filter((line) =>
    activeReturnIds.has(line.returnId),
  )

  const productTotals = new Map<
    string,
    { name: string; sku: string; quantity: Decimal; salesAmount: Decimal }
  >()
  for (const line of lines) {
    const current = productTotals.get(line.productId) ?? {
      name: line.productNameSnapshot,
      sku: line.skuSnapshot,
      quantity: new Amount(0),
      salesAmount: new Amount(0),
    }
    const quantity = new Amount(line.quantity)
    if (!quantity.isFinite() || quantity.isNegative()) {
      throw new Error('Stored sales quantity is invalid.')
    }
    current.quantity = current.quantity.plus(quantity)
    current.salesAmount = current.salesAmount.plus(
      parseMoney(line.netAmount, 'line sales amount'),
    )
    productTotals.set(line.productId, current)
  }

  const currentOutstanding = records.allInvoices
    .filter((invoice) => invoice.status !== 'voided')
    .map((invoice) => invoice.balanceDue)
  const grossProfitBeforeReturns = sumMoney(
    activeInvoices.map((invoice) => invoice.grossProfit),
    'gross profit',
  )
  const returnsTotal = sumMoney(
    returns.map((saleReturn) => saleReturn.returnAmount),
    'return amount',
  )
  const returnedStockCost = sumMoney(
    returnLines.map((line) => line.costReturned),
    'returned stock cost',
  )
  const operatingExpensesTotal = sumMoney(
    records.periodExpenses.map((expense) => expense.amount),
    'operating expense',
  )
  const grossProfitAfterReturns = grossProfitBeforeReturns
    .minus(returnsTotal)
    .plus(returnedStockCost)

  return {
    invoiceCount: activeInvoices.length,
    salesTotal: sumMoney(
      activeInvoices.map((invoice) => invoice.totalPayable),
      'invoice total',
    ).toFixed(2),
    discountTotal: sumMoney(
      activeInvoices.flatMap((invoice) => [
        invoice.lineDiscountTotal,
        invoice.invoiceDiscountTotal,
      ]),
      'invoice discount',
    ).toFixed(2),
    grossProfitBeforeReturns: grossProfitBeforeReturns.toFixed(2),
    collectionsTotal: sumMoney(
      payments.map((payment) => payment.amount),
      'payment amount',
    ).toFixed(2),
    returnsTotal: returnsTotal.toFixed(2),
    returnedStockCost: returnedStockCost.toFixed(2),
    refundsTotal: sumMoney(
      refunds.map((refund) => refund.amount),
      'refund amount',
    ).toFixed(2),
    operatingExpensesTotal: operatingExpensesTotal.toFixed(2),
    grossProfitAfterReturns: grossProfitAfterReturns.toFixed(2),
    netOperatingResult: grossProfitAfterReturns
      .minus(operatingExpensesTotal)
      .toFixed(2),
    currentOutstanding: sumMoney(currentOutstanding, 'balance due').toFixed(2),
    topProducts: [...productTotals.entries()]
      .map(([productId, item]) => ({
        productId,
        name: item.name,
        sku: item.sku,
        quantity: item.quantity.toFixed(6),
        salesAmount: item.salesAmount.toFixed(2),
      }))
      .sort((left, right) =>
        new Amount(right.salesAmount).comparedTo(left.salesAmount),
      )
      .slice(0, 5),
  }
}

export async function getSalesReport(
  startDate: string,
  endDate: string,
): Promise<SalesReport> {
  const bounds = toLocalDateBounds(startDate, endDate)
  const [
    periodInvoices,
    periodPayments,
    periodReturns,
    periodRefunds,
    periodExpenses,
    allInvoices,
  ] =
    await Promise.all([
      db.salesInvoices
        .where('createdAt')
        .between(bounds.start, bounds.end, true, false)
        .toArray(),
      db.salePayments
        .where('createdAt')
        .between(bounds.start, bounds.end, true, false)
        .toArray(),
      db.saleReturns
        .where('createdAt')
        .between(bounds.start, bounds.end, true, false)
        .toArray(),
      db.saleRefunds
        .where('createdAt')
        .between(bounds.start, bounds.end, true, false)
        .toArray(),
      db.operatingExpenses
        .where('expenseDate')
        .between(startDate, endDate, true, true)
        .toArray(),
      db.salesInvoices.toArray(),
    ])
  const invoiceIds = periodInvoices.map((invoice) => invoice.id)
  const returnIds = periodReturns.map((saleReturn) => saleReturn.id)
  const periodLines =
    invoiceIds.length === 0
      ? []
      : await db.salesLines.where('invoiceId').anyOf(invoiceIds).toArray()
  const periodReturnLines =
    returnIds.length === 0
      ? []
      : await db.saleReturnLines.where('returnId').anyOf(returnIds).toArray()

  return calculateSalesReport({
    periodInvoices,
    periodLines,
    periodPayments,
    periodReturns,
    periodReturnLines,
    periodRefunds,
    periodExpenses,
    allInvoices,
  })
}
