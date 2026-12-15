import Decimal from 'decimal.js'
import { db } from './localDb'
import { normalizeCustomerName, requireCustomerPhone } from './customerFormatting'
import type { Customer } from '../types/customer'
import type { PaymentMethod, SalePayment, SaleRefund, SalesInvoice } from '../types/sales'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const paymentMethods: PaymentMethod[] = [
  'cash',
  'upi',
  'card',
  'bank_transfer',
  'other',
]

export interface CreateCustomerInput {
  name: string
  phone?: string
}

export interface CollectCustomerPaymentInput {
  id: string
  customerId: string
  invoiceId: string
  amount: string
  method: PaymentMethod
}

export interface CollectCustomerPaymentResult {
  invoice: SalesInvoice
  payment: SalePayment
  wasDuplicate: boolean
}

export interface CustomerLedger {
  customer: Customer
  invoices: SalesInvoice[]
  payments: SalePayment[]
  refunds: SaleRefund[]
  totalOutstanding: string
}

function parseMoney(value: string, fieldName: string): Decimal {
  const clean = value.trim()

  if (!moneyPattern.test(clean)) {
    throw new Error(`${fieldName} must be a non-negative amount with up to 2 decimals.`)
  }

  const amount = new Amount(clean)

  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`${fieldName} cannot be negative.`)
  }

  return amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function sumMoney(records: { amount: string }[], fieldName: string): Decimal {
  return records.reduce(
    (total, record) => total.plus(parseMoney(record.amount, fieldName)),
    new Amount(0),
  )
}

function optionalMoney(value: string | undefined, fieldName: string): Decimal {
  return parseMoney(value ?? '0.00', fieldName)
}

export async function createCustomer(
  input: CreateCustomerInput,
): Promise<Customer> {
  const name = input.name.trim().normalize('NFKC').replace(/\s+/g, ' ')
  const normalizedName = normalizeCustomerName(name)
  const phone = input.phone?.trim() || undefined
  const normalizedPhone = requireCustomerPhone(phone ?? '')

  if (!name) {
    throw new Error('Customer name is required.')
  }

  return db.transaction('rw', db.customers, async () => {
    if (normalizedPhone) {
      const existing = await db.customers
        .where('normalizedPhone')
        .equals(normalizedPhone)
        .first()

      if (existing) {
        throw new Error('A customer with this phone number already exists.')
      }
    } else {
      const sameName = await db.customers
        .where('normalizedName')
        .equals(normalizedName)
        .toArray()

      if (sameName.some((customer) => !customer.normalizedPhone)) {
        throw new Error('A customer with this name already exists.')
      }
    }

    const now = new Date().toISOString()
    const customer: Customer = {
      id: crypto.randomUUID(),
      name,
      normalizedName,
      phone,
      normalizedPhone,
      createdAt: now,
      updatedAt: now,
    }

    await db.customers.add(customer)
    return customer
  })
}

export async function getCustomerLedger(
  customerId: string,
): Promise<CustomerLedger> {
  const customer = await db.customers.get(customerId)

  if (!customer) {
    throw new Error('Customer account not found.')
  }

  const invoices = await db.salesInvoices
    .where('customerId')
    .equals(customerId)
    .toArray()
  const invoiceIds = invoices.map((invoice) => invoice.id)
  const [payments, refunds] =
    invoiceIds.length === 0
      ? [[], []]
      : await Promise.all([
          db.salePayments.where('invoiceId').anyOf(invoiceIds).toArray(),
          db.saleRefunds.where('saleId').anyOf(invoiceIds).toArray(),
        ])
  const totalOutstanding = invoices.reduce((total, invoice) => {
    if (invoice.status === 'voided') return total
    return total.plus(parseMoney(invoice.balanceDue, 'balance due'))
  }, new Amount(0))

  invoices.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  payments.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  refunds.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  return {
    customer,
    invoices,
    payments,
    refunds,
    totalOutstanding: totalOutstanding.toFixed(2),
  }
}

export async function collectCustomerPayment(
  input: CollectCustomerPaymentInput,
): Promise<CollectCustomerPaymentResult> {
  const paymentId = input.id.trim()
  const customerId = input.customerId.trim()
  const invoiceId = input.invoiceId.trim()

  if (!paymentId) {
    throw new Error('Payment ID is required.')
  }

  if (!customerId || !invoiceId) {
    throw new Error('Customer and receipt are required.')
  }

  const amount = parseMoney(input.amount, 'Payment amount')

  if (amount.isZero()) {
    throw new Error('Payment amount must be greater than zero.')
  }

  if (!paymentMethods.includes(input.method)) {
    throw new Error('Select a supported payment method.')
  }

  return db.transaction<CollectCustomerPaymentResult>(
    'rw',
    [
      db.customers,
      db.salesInvoices,
      db.salePayments,
      db.saleReturns,
      db.saleRefunds,
    ],
    async () => {
      const existing = await db.salePayments.get(paymentId)

      if (existing) {
        const sameRequest =
          existing.invoiceId === invoiceId &&
          existing.method === input.method &&
          parseMoney(existing.amount, 'recorded payment').equals(amount)

        if (!sameRequest) {
          throw new Error('This payment ID has already been used for different data.')
        }

        const existingInvoice = await db.salesInvoices.get(invoiceId)

        if (!existingInvoice || existingInvoice.customerId !== customerId) {
          throw new Error('Receipt does not belong to this customer account.')
        }

        return {
          invoice: existingInvoice,
          payment: existing,
          wasDuplicate: true,
        }
      }

      const [customer, invoice] = await Promise.all([
        db.customers.get(customerId),
        db.salesInvoices.get(invoiceId),
      ])

      if (!customer) {
        throw new Error('Customer account not found.')
      }

      if (!invoice || invoice.customerId !== customerId) {
        throw new Error('Receipt does not belong to this customer account.')
      }

      if (invoice.status === 'voided') {
        throw new Error('A voided receipt cannot accept payment.')
      }

      if (invoice.status === 'returned') {
        throw new Error('A fully returned receipt cannot accept payment.')
      }

      const [payments, returns, refunds] = await Promise.all([
        db.salePayments.where('invoiceId').equals(invoiceId).toArray(),
        db.saleReturns.where('saleId').equals(invoiceId).toArray(),
        db.saleRefunds.where('saleId').equals(invoiceId).toArray(),
      ])
      const paid = sumMoney(
        payments.map((payment) => ({ amount: payment.amount })),
        'recorded payment',
      )
      const returned = sumMoney(
        returns.map((saleReturn) => ({ amount: saleReturn.returnAmount })),
        'recorded return',
      )
      const refunded = sumMoney(
        refunds.map((refund) => ({ amount: refund.amount })),
        'recorded refund',
      )
      const invoicePaid = parseMoney(invoice.amountPaid, 'receipt amount paid')
      const invoiceReturned = optionalMoney(
        invoice.returnedAmount,
        'receipt returned amount',
      )
      const invoiceRefunded = optionalMoney(
        invoice.refundedAmount,
        'receipt refunded amount',
      )

      if (!paid.equals(invoicePaid)) {
        throw new Error('Payment records do not match the receipt amount paid.')
      }

      if (!returned.equals(invoiceReturned) || !refunded.equals(invoiceRefunded)) {
        throw new Error('Return and refund records do not match the receipt.')
      }

      const totalPayable = parseMoney(invoice.totalPayable, 'receipt total')
      const netPayable = totalPayable.minus(returned)

      if (netPayable.isNegative() || refunded.gt(paid)) {
        throw new Error('Receipt payment and return totals are inconsistent.')
      }

      const actualBalance = Decimal.max(
        netPayable.minus(paid.minus(refunded)),
        new Amount(0),
      )
      const storedBalance = parseMoney(invoice.balanceDue, 'receipt balance due')

      if (!actualBalance.equals(storedBalance)) {
        throw new Error('Receipt balance does not reconcile with its ledger.')
      }

      if (amount.gt(actualBalance)) {
        throw new Error('Payment amount cannot exceed the outstanding balance.')
      }

      const now = new Date().toISOString()
      const payment: SalePayment = {
        id: paymentId,
        invoiceId,
        amount: amount.toFixed(2),
        method: input.method,
        createdAt: now,
      }
      const updatedInvoice: SalesInvoice = {
        ...invoice,
        amountPaid: paid.plus(amount).toFixed(2),
        balanceDue: actualBalance.minus(amount).toFixed(2),
      }

      await db.salePayments.add(payment)
      await db.salesInvoices.put(updatedInvoice)

      return { invoice: updatedInvoice, payment, wasDuplicate: false }
    },
  )
}
