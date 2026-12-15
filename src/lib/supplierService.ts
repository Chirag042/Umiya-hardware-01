import Decimal from 'decimal.js'
import { db } from './localDb'
import { normalizeSupplierName, normalizeSupplierPhone } from './supplierFormatting'
import type {
  Purchase,
  PurchaseLine,
  SupplierCredit,
} from '../types/purchase'
import type { Supplier, SupplierPayment } from '../types/supplier'
import type { PaymentMethod } from '../types/sales'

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

export interface CreateSupplierInput {
  name: string
  phone?: string
}

export interface SupplierLedgerPurchase extends Purchase {
  invoiceTotal: string
  amountPaid: string
  balanceDue: string
}

export interface SupplierLedger {
  supplier: Supplier
  purchases: SupplierLedgerPurchase[]
  payments: SupplierPayment[]
  credits: SupplierCredit[]
  totalPurchased: string
  totalPaid: string
  totalOutstanding: string
}

export interface RecordSupplierPaymentInput {
  id: string
  supplierId: string
  purchaseId: string
  amount: string
  method: PaymentMethod
}

export interface RecordSupplierPaymentResult {
  payment: SupplierPayment
  purchase: SupplierLedgerPurchase
  wasDuplicate: boolean
}

function parseMoney(value: string, fieldName: string): Decimal {
  const clean = value.trim()
  if (!moneyPattern.test(clean)) {
    throw new Error(`Stored ${fieldName} must have up to 2 decimal places.`)
  }
  const amount = new Amount(clean)
  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`Stored ${fieldName} cannot be negative.`)
  }
  return amount
}

function toPurchaseTotal(lines: PurchaseLine[]): Decimal {
  return lines.reduce(
    (total, line) =>
      total
        .plus(parseMoney(line.lineValueExcludingTax, 'purchase line total'))
        .plus(parseMoney(line.purchaseTaxAmount, 'purchase tax')),
    new Amount(0),
  )
}

function buildLedgerPurchase(
  purchase: Purchase,
  lines: PurchaseLine[],
  payments: SupplierPayment[],
  credits: SupplierCredit[] = [],
): SupplierLedgerPurchase {
  const invoiceTotal = toPurchaseTotal(lines)
  const amountPaid = payments.reduce(
    (total, payment) => total.plus(parseMoney(payment.amount, 'supplier payment')),
    new Amount(0),
  )
  const credited = credits.reduce(
    (total, credit) => total.plus(parseMoney(credit.amount, 'supplier credit')),
    new Amount(0),
  )
  const payable = invoiceTotal.minus(credited)
  if (payable.isNegative()) {
    throw new Error('Supplier credits exceed the purchase invoice total.')
  }
  return {
    ...purchase,
    invoiceTotal: invoiceTotal.toFixed(2),
    amountPaid: amountPaid.toFixed(2),
    balanceDue: Decimal.max(
      payable.minus(amountPaid),
      new Amount(0),
    ).toFixed(2),
  }
}

function matchesPayment(
  existing: SupplierPayment,
  input: RecordSupplierPaymentInput,
  amount: Decimal,
): boolean {
  return (
    existing.supplierId === input.supplierId &&
    existing.purchaseId === input.purchaseId &&
    parseMoney(existing.amount, 'recorded payment').equals(amount) &&
    existing.method === input.method
  )
}

export async function createSupplier(input: CreateSupplierInput): Promise<Supplier> {
  const name = input.name.trim().normalize('NFKC').replace(/\s+/g, ' ')
  const normalizedName = normalizeSupplierName(name)
  const phone = normalizeSupplierPhone(input.phone)
  if (!name) throw new Error('Supplier name is required.')
  if (name.length > 150) throw new Error('Supplier name must be 150 characters or fewer.')
  if (phone && phone.length > 40) throw new Error('Supplier phone must be 40 characters or fewer.')

  return db.transaction('rw', db.suppliers, async () => {
    const existing = await db.suppliers
      .where('normalizedName')
      .equals(normalizedName)
      .first()
    if (existing) throw new Error('A supplier with this name already exists.')

    const now = new Date().toISOString()
    const supplier: Supplier = {
      id: crypto.randomUUID(),
      name,
      normalizedName,
      phone,
      createdAt: now,
      updatedAt: now,
    }
    await db.suppliers.add(supplier)
    return supplier
  })
}

export async function getSupplierLedger(supplierId: string): Promise<SupplierLedger> {
  const supplier = await db.suppliers.get(supplierId)
  if (!supplier) throw new Error('Supplier account not found.')

  const purchases = (await db.purchases
    .where('supplierId')
    .equals(supplierId)
    .toArray())
    .filter((purchase) => purchase.status === 'posted')
  const purchaseIds = purchases.map((purchase) => purchase.id)
  const [lines, payments, credits] =
    purchaseIds.length === 0
      ? [[], [], []]
      : await Promise.all([
          db.purchaseLines.where('purchaseId').anyOf(purchaseIds).toArray(),
          db.supplierPayments.where('purchaseId').anyOf(purchaseIds).toArray(),
          db.supplierCredits.where('purchaseId').anyOf(purchaseIds).toArray(),
        ])
  const linesByPurchase = new Map<string, PurchaseLine[]>()
  for (const line of lines) {
    const grouped = linesByPurchase.get(line.purchaseId) ?? []
    grouped.push(line)
    linesByPurchase.set(line.purchaseId, grouped)
  }
  const paymentsByPurchase = new Map<string, SupplierPayment[]>()
  for (const payment of payments) {
    const grouped = paymentsByPurchase.get(payment.purchaseId) ?? []
    grouped.push(payment)
    paymentsByPurchase.set(payment.purchaseId, grouped)
  }
  const creditsByPurchase = new Map<string, SupplierCredit[]>()
  for (const credit of credits) {
    const grouped = creditsByPurchase.get(credit.purchaseId) ?? []
    grouped.push(credit)
    creditsByPurchase.set(credit.purchaseId, grouped)
  }

  const ledgerPurchases = purchases
    .map((purchase) =>
      buildLedgerPurchase(
        purchase,
        linesByPurchase.get(purchase.id) ?? [],
        paymentsByPurchase.get(purchase.id) ?? [],
        creditsByPurchase.get(purchase.id) ?? [],
      ),
    )
    .sort((left, right) => right.purchaseDate.localeCompare(left.purchaseDate))

  const totalPurchased = ledgerPurchases.reduce(
    (total, purchase) =>
      total.plus(purchase.invoiceTotal).minus(
        credits
          .filter((credit) => credit.purchaseId === purchase.id)
          .reduce(
            (creditTotal, credit) =>
              creditTotal.plus(parseMoney(credit.amount, 'supplier credit')),
            new Amount(0),
          ),
      ),
    new Amount(0),
  )
  const totalPaid = payments.reduce(
    (total, payment) => total.plus(parseMoney(payment.amount, 'supplier payment')),
    new Amount(0),
  )
  return {
    supplier,
    purchases: ledgerPurchases,
    payments: payments.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    credits: credits.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    totalPurchased: totalPurchased.toFixed(2),
    totalPaid: totalPaid.toFixed(2),
    totalOutstanding: ledgerPurchases
      .reduce(
        (total, purchase) =>
          total.plus(parseMoney(purchase.balanceDue, 'supplier balance')),
        new Amount(0),
      )
      .toFixed(2),
  }
}

export async function recordSupplierPayment(
  input: RecordSupplierPaymentInput,
): Promise<RecordSupplierPaymentResult> {
  const id = input.id.trim()
  const amount = parseMoney(input.amount, 'Payment amount')
  if (!id || id.length > 200) throw new Error('Payment ID is required.')
  if (!amount.gt(0)) throw new Error('Payment amount must be greater than zero.')
  if (!paymentMethods.includes(input.method)) {
    throw new Error('Select a supported payment method.')
  }

  return db.transaction(
    'rw',
    [
      db.suppliers,
      db.purchases,
      db.purchaseLines,
      db.supplierPayments,
      db.supplierCredits,
    ],
    async () => {
      const existing = await db.supplierPayments.get(id)
      if (existing) {
        if (!matchesPayment(existing, input, amount)) {
          throw new Error('This payment ID already exists with different details.')
        }
        const purchase = await db.purchases.get(existing.purchaseId)
        if (!purchase) throw new Error('Purchase invoice not found.')
        const lines = await db.purchaseLines
          .where('purchaseId')
          .equals(purchase.id)
          .toArray()
        const payments = await db.supplierPayments
          .where('purchaseId')
          .equals(purchase.id)
          .toArray()
        const credits = await db.supplierCredits
          .where('purchaseId')
          .equals(purchase.id)
          .toArray()
        return {
          payment: existing,
          purchase: buildLedgerPurchase(purchase, lines, payments, credits),
          wasDuplicate: true,
        }
      }

      const [supplier, purchase] = await Promise.all([
        db.suppliers.get(input.supplierId),
        db.purchases.get(input.purchaseId),
      ])
      if (!supplier) throw new Error('Supplier account not found.')
      if (!purchase || purchase.status !== 'posted') {
        throw new Error('Posted purchase invoice not found.')
      }
      if (purchase.supplierId !== supplier.id) {
        throw new Error('Purchase invoice does not belong to this supplier.')
      }

      const [lines, priorPayments, priorCredits] = await Promise.all([
        db.purchaseLines.where('purchaseId').equals(purchase.id).toArray(),
        db.supplierPayments.where('purchaseId').equals(purchase.id).toArray(),
        db.supplierCredits.where('purchaseId').equals(purchase.id).toArray(),
      ])
      const ledgerPurchase = buildLedgerPurchase(
        purchase,
        lines,
        priorPayments,
        priorCredits,
      )
      const balanceDue = parseMoney(ledgerPurchase.balanceDue, 'purchase balance')
      if (amount.gt(balanceDue)) {
        throw new Error('Payment amount cannot exceed the purchase balance due.')
      }

      const payment: SupplierPayment = {
        id,
        supplierId: supplier.id,
        purchaseId: purchase.id,
        amount: amount.toFixed(2),
        method: input.method,
        createdAt: new Date().toISOString(),
      }
      await db.supplierPayments.add(payment)
      return {
        payment,
        purchase: buildLedgerPurchase(
          purchase,
          lines,
          [...priorPayments, payment],
          priorCredits,
        ),
        wasDuplicate: false,
      }
    },
  )
}
