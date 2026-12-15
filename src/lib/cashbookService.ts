import Decimal from 'decimal.js'
import { db } from './localDb'
import type { OperatingExpense } from '../types/operatingExpense'
import type { Purchase } from '../types/purchase'
import type { SalePayment, SaleRefund, SalesInvoice } from '../types/sales'
import type { Supplier, SupplierPayment } from '../types/supplier'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const datePattern = /^\d{4}-\d{2}-\d{2}$/

export type CashbookDirection = 'in' | 'out'

export interface CashbookEntry {
  id: string
  date: string
  timestamp: string
  direction: CashbookDirection
  category: 'sale_payment' | 'supplier_payment' | 'operating_expense' | 'customer_refund'
  description: string
  reference: string
  method: SalePayment['method']
  amount: string
}

export interface CashbookSummary {
  totalReceived: string
  totalPaid: string
  netMovement: string
  transactionCount: number
  entries: CashbookEntry[]
}

export interface CashbookRecords {
  salePayments: SalePayment[]
  saleRefunds: SaleRefund[]
  supplierPayments: SupplierPayment[]
  operatingExpenses: OperatingExpense[]
  invoices: SalesInvoice[]
  purchases: Purchase[]
  suppliers: Supplier[]
}

function localDateFromTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) {
    throw new Error('Stored cashbook transaction date is invalid.')
  }
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseMoney(value: string): Decimal {
  const clean = value.trim()
  if (!moneyPattern.test(clean)) {
    throw new Error('Stored cashbook amount is invalid.')
  }
  const amount = new Amount(clean)
  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error('Stored cashbook amount is invalid.')
  }
  return amount
}

function inRange(date: string, startDate: string, endDate: string): boolean {
  return date >= startDate && date <= endDate
}

function validateDateRange(startDate: string, endDate: string): void {
  if (!datePattern.test(startDate) || !datePattern.test(endDate)) {
    throw new Error('Choose a valid start and end date.')
  }
  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T00:00:00`)
  const format = (date: Date) => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    format(start) !== startDate ||
    format(end) !== endDate
  ) {
    throw new Error('Choose a valid start and end date.')
  }
  if (start > end) {
    throw new Error('Start date must be on or before end date.')
  }
}

export function calculateCashbook(
  records: CashbookRecords,
  startDate: string,
  endDate: string,
): CashbookSummary {
  validateDateRange(startDate, endDate)
  const invoiceById = new Map(
    records.invoices.map((invoice) => [invoice.id, invoice]),
  )
  const purchaseById = new Map(
    records.purchases.map((purchase) => [purchase.id, purchase]),
  )
  const supplierById = new Map(
    records.suppliers.map((supplier) => [supplier.id, supplier]),
  )
  const entries: CashbookEntry[] = []

  for (const payment of records.salePayments) {
    const invoice = invoiceById.get(payment.invoiceId)
    if (!invoice || invoice.status === 'voided') continue
    const date = localDateFromTimestamp(payment.createdAt)
    if (!inRange(date, startDate, endDate)) continue
    entries.push({
      id: `sale-payment:${payment.id}`,
      date,
      timestamp: payment.createdAt,
      direction: 'in',
      category: 'sale_payment',
      description: `Sale payment · ${invoice.customerName || 'Walk-in customer'}`,
      reference: invoice.receiptCode,
      method: payment.method,
      amount: parseMoney(payment.amount).toFixed(2),
    })
  }

  for (const refund of records.saleRefunds) {
    const invoice = invoiceById.get(refund.saleId)
    if (!invoice || invoice.status === 'voided') continue
    const date = localDateFromTimestamp(refund.createdAt)
    if (!inRange(date, startDate, endDate)) continue
    entries.push({
      id: `customer-refund:${refund.id}`,
      date,
      timestamp: refund.createdAt,
      direction: 'out',
      category: 'customer_refund',
      description: `Customer refund · ${invoice.customerName || 'Walk-in customer'}`,
      reference: invoice.receiptCode,
      method: refund.method,
      amount: parseMoney(refund.amount).toFixed(2),
    })
  }

  for (const payment of records.supplierPayments) {
    const purchase = purchaseById.get(payment.purchaseId)
    if (!purchase || purchase.status !== 'posted') continue
    const date = localDateFromTimestamp(payment.createdAt)
    if (!inRange(date, startDate, endDate)) continue
    const supplier = supplierById.get(payment.supplierId)
    entries.push({
      id: `supplier-payment:${payment.id}`,
      date,
      timestamp: payment.createdAt,
      direction: 'out',
      category: 'supplier_payment',
      description: `Supplier payment · ${supplier?.name ?? purchase.supplierName}`,
      reference: purchase.supplierInvoiceNumber || purchase.id,
      method: payment.method,
      amount: parseMoney(payment.amount).toFixed(2),
    })
  }

  for (const expense of records.operatingExpenses) {
    if (!inRange(expense.expenseDate, startDate, endDate)) continue
    localDateFromTimestamp(expense.createdAt)
    entries.push({
      id: `operating-expense:${expense.id}`,
      date: expense.expenseDate,
      timestamp: expense.createdAt,
      direction: 'out',
      category: 'operating_expense',
      description: `Operating expense · ${expense.description}`,
      reference: expense.payee || expense.category,
      method: expense.paymentMethod,
      amount: parseMoney(expense.amount).toFixed(2),
    })
  }

  const received = entries
    .filter((entry) => entry.direction === 'in')
    .reduce((total, entry) => total.plus(entry.amount), new Amount(0))
  const paid = entries
    .filter((entry) => entry.direction === 'out')
    .reduce((total, entry) => total.plus(entry.amount), new Amount(0))

  entries.sort(
    (left, right) =>
      right.date.localeCompare(left.date) ||
      right.timestamp.localeCompare(left.timestamp) ||
      left.id.localeCompare(right.id),
  )

  return {
    totalReceived: received.toFixed(2),
    totalPaid: paid.toFixed(2),
    netMovement: received.minus(paid).toFixed(2),
    transactionCount: entries.length,
    entries,
  }
}

export async function getCashbook(
  startDate: string,
  endDate: string,
): Promise<CashbookSummary> {
  validateDateRange(startDate, endDate)
  const start = new Date(`${startDate}T00:00:00`)
  const end = new Date(`${endDate}T00:00:00`)
  end.setDate(end.getDate() + 1)
  const startIso = start.toISOString()
  const endIso = end.toISOString()
  const [
    salePayments,
    saleRefunds,
    supplierPayments,
    operatingExpenses,
    invoices,
    purchases,
    suppliers,
  ] = await Promise.all([
    db.salePayments.where('createdAt').between(startIso, endIso, true, false).toArray(),
    db.saleRefunds.where('createdAt').between(startIso, endIso, true, false).toArray(),
    db.supplierPayments.where('createdAt').between(startIso, endIso, true, false).toArray(),
    db.operatingExpenses.where('expenseDate').between(startDate, endDate, true, true).toArray(),
    db.salesInvoices.toArray(),
    db.purchases.toArray(),
    db.suppliers.toArray(),
  ])
  return calculateCashbook(
    { salePayments, saleRefunds, supplierPayments, operatingExpenses, invoices, purchases, suppliers },
    startDate,
    endDate,
  )
}
