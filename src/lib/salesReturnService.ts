import Decimal from 'decimal.js'
import { db } from './localDb'
import { getInventoryValuation } from './inventoryValuationService'
import { receiveStockAtLandedCost } from './weightedAverage'
import type { StockMovement } from '../types/catalog'
import type {
  PaymentMethod,
  SaleRefund,
  SaleReturn,
  SaleReturnLine,
  SalesInvoice,
} from '../types/sales'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const supportedPaymentMethods: PaymentMethod[] = [
  'cash',
  'upi',
  'card',
  'bank_transfer',
  'other',
]

export interface SaleReturnLineInput {
  saleLineId: string
  quantity: string
}

export interface PostSaleReturnInput {
  /** Generate once for a return attempt and retain if retrying. */
  id: string
  saleId: string
  reason: string
  lines: SaleReturnLineInput[]
  refundMethod?: PaymentMethod
}

export interface PostSaleReturnResult {
  invoice: SalesInvoice
  saleReturn: SaleReturn
  lines: SaleReturnLine[]
  refund?: SaleRefund
  stockMovements: StockMovement[]
}

function parseQuantity(value: string, fieldName: string): Decimal {
  const clean = value.trim()

  if (!quantityPattern.test(clean)) {
    throw new Error(`${fieldName} must have up to 6 decimal places.`)
  }

  const quantity = new Amount(clean)

  if (!quantity.isFinite() || quantity.lte(0)) {
    throw new Error(`${fieldName} must be greater than zero.`)
  }

  return quantity
}

function parseStoredMoney(value: string, fieldName: string): Decimal {
  if (!moneyPattern.test(value)) {
    throw new Error(`Stored ${fieldName} is invalid.`)
  }

  const amount = new Amount(value)

  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`Stored ${fieldName} is invalid.`)
  }

  return amount
}

function money(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function sumMoney(
  records: { amount: string }[],
  fieldName: string,
): Decimal {
  return records.reduce(
    (total, record) => total.plus(parseStoredMoney(record.amount, fieldName)),
    new Amount(0),
  )
}

export async function postSaleReturn(
  input: PostSaleReturnInput,
): Promise<PostSaleReturnResult> {
  const returnId = input.id.trim()
  const saleId = input.saleId.trim()
  const reason = input.reason.trim()

  if (!returnId) {
    throw new Error('Return ID is required.')
  }

  if (!saleId) {
    throw new Error('Sale ID is required.')
  }

  if (!reason) {
    throw new Error('A return reason is required.')
  }

  if (input.lines.length === 0) {
    throw new Error('Select at least one item to return.')
  }

  const requestedLineIds = new Set<string>()

  for (const line of input.lines) {
    if (!line.saleLineId.trim() || requestedLineIds.has(line.saleLineId)) {
      throw new Error('Return lines must reference unique sale lines.')
    }

    requestedLineIds.add(line.saleLineId)
    parseQuantity(line.quantity, 'Return quantity')
  }

  return db.transaction<PostSaleReturnResult>(
    'rw',
    [
      db.products,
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
      if (await db.saleReturns.get(returnId)) {
        throw new Error('This return ID has already been used.')
      }

      const invoice = await db.salesInvoices.get(saleId)

      if (!invoice) {
        throw new Error('Sale receipt not found.')
      }

      if (invoice.status === 'voided') {
        throw new Error('A voided sale cannot be returned.')
      }

      if (invoice.status === 'returned') {
        throw new Error('All items on this sale have already been returned.')
      }

      const saleLines = await db.salesLines
        .where('invoiceId')
        .equals(saleId)
        .toArray()
      const previousReturns = await db.saleReturns
        .where('saleId')
        .equals(saleId)
        .toArray()
      const previousPayments = await db.salePayments
        .where('invoiceId')
        .equals(saleId)
        .toArray()
      const previousReturnIds = previousReturns.map((saleReturn) => saleReturn.id)
      const previousReturnLines =
        previousReturnIds.length === 0
          ? []
          : await db.saleReturnLines
              .where('returnId')
              .anyOf(previousReturnIds)
              .toArray()
      const previousRefunds = await db.saleRefunds
        .where('saleId')
        .equals(saleId)
        .toArray()

      const previousReturnAmount = sumMoney(
        previousReturns.map((saleReturn) => ({
          amount: saleReturn.returnAmount,
        })),
        'return amount',
      )
      const previousRefundAmount = sumMoney(
        previousRefunds.map((refund) => ({ amount: refund.amount })),
        'refund amount',
      )
      const previousReturnRefundAmount = sumMoney(
        previousReturns.map((saleReturn) => ({
          amount: saleReturn.refundAmount,
        })),
        'recorded refund amount',
      )

      if (!previousRefundAmount.equals(previousReturnRefundAmount)) {
        throw new Error('Existing refund records do not match the return ledger.')
      }

      const lineTotals = new Map<
        string,
        { quantity: Decimal; returnAmount: Decimal; costReturned: Decimal }
      >()

      for (const returnLine of previousReturnLines) {
        const total = lineTotals.get(returnLine.saleLineId) ?? {
          quantity: new Amount(0),
          returnAmount: new Amount(0),
          costReturned: new Amount(0),
        }

        total.quantity = total.quantity.plus(
          parseQuantity(returnLine.quantity, 'Stored return quantity'),
        )
        total.returnAmount = total.returnAmount.plus(
          parseStoredMoney(returnLine.returnAmount, 'line return amount'),
        )
        total.costReturned = total.costReturned.plus(
          parseStoredMoney(returnLine.costReturned, 'returned cost'),
        )
        lineTotals.set(returnLine.saleLineId, total)
      }

      const originalReturnValue = saleLines.reduce(
        (total, line) =>
          total.plus(parseStoredMoney(line.netAmount, 'sale line amount')),
        new Amount(0),
      )
      const originalTotalPayable = parseStoredMoney(
        invoice.totalPayable,
        'invoice total',
      )
      const originalAmountPaid = parseStoredMoney(
        invoice.amountPaid,
        'amount paid',
      )
      const invoiceReturnedAmount = parseStoredMoney(
        invoice.returnedAmount ?? '0.00',
        'invoice returned amount',
      )
      const invoiceRefundedAmount = parseStoredMoney(
        invoice.refundedAmount ?? '0.00',
        'invoice refunded amount',
      )
      const paymentLedgerTotal = sumMoney(
        previousPayments.map((payment) => ({ amount: payment.amount })),
        'payment amount',
      )
      const ledgerReturnValue = sumMoney(
        previousReturnLines.map((line) => ({ amount: line.returnAmount })),
        'line return amount',
      )

      if (
        !previousReturnAmount.equals(invoiceReturnedAmount) ||
        !previousRefundAmount.equals(invoiceRefundedAmount)
      ) {
        throw new Error('Return totals do not match the receipt.')
      }

      if (!originalReturnValue.equals(originalTotalPayable)) {
        throw new Error('Sale line totals do not match the original receipt total.')
      }

      if (!paymentLedgerTotal.equals(originalAmountPaid)) {
        throw new Error('Payment records do not match the original receipt amount.')
      }

      if (!previousReturnAmount.equals(ledgerReturnValue)) {
        throw new Error('Existing return records do not match the return lines.')
      }

      if (
        previousReturnAmount.gt(originalReturnValue) ||
        previousRefundAmount.gt(originalAmountPaid)
      ) {
        throw new Error('Existing return totals exceed the original sale.')
      }

      const priorBalance = Decimal.max(
        originalTotalPayable
          .minus(previousReturnAmount)
          .minus(originalAmountPaid.minus(previousRefundAmount)),
        new Amount(0),
      )

      if (!priorBalance.equals(parseStoredMoney(invoice.balanceDue, 'balance due'))) {
        throw new Error('Receipt balance does not reconcile with its return ledger.')
      }

      const saleLineById = new Map(saleLines.map((line) => [line.id, line]))
      const preparedLines: {
        source: (typeof saleLines)[number]
        quantity: Decimal
        returnAmount: Decimal
        costReturned: Decimal
      }[] = []

      for (const requestedLine of input.lines) {
        const source = saleLineById.get(requestedLine.saleLineId)

        if (!source) {
          throw new Error('A return item does not belong to this receipt.')
        }

        const soldQuantity = parseQuantity(source.quantity, 'Stored sale quantity')
        const prior = lineTotals.get(source.id) ?? {
          quantity: new Amount(0),
          returnAmount: new Amount(0),
          costReturned: new Amount(0),
        }
        const quantity = parseQuantity(requestedLine.quantity, 'Return quantity')

        if (prior.quantity.plus(quantity).gt(soldQuantity)) {
          throw new Error(
            `Return quantity exceeds the remaining quantity for ${source.productNameSnapshot}.`,
          )
        }

        const isFinalQuantity = prior.quantity.plus(quantity).equals(soldQuantity)
        const originalNetAmount = parseStoredMoney(
          source.netAmount,
          'sale line amount',
        )
        const originalCost = parseStoredMoney(source.costOfGoods, 'sale line cost')
        const returnAmount = isFinalQuantity
          ? originalNetAmount.minus(prior.returnAmount)
          : money(originalNetAmount.times(quantity).div(soldQuantity))
        const costReturned = isFinalQuantity
          ? originalCost.minus(prior.costReturned)
          : money(originalCost.times(quantity).div(soldQuantity))

        if (returnAmount.isNegative() || costReturned.isNegative()) {
          throw new Error('Return allocation exceeds the original sale line.')
        }

        preparedLines.push({
          source,
          quantity,
          returnAmount,
          costReturned,
        })
      }

      const returnAmount = preparedLines.reduce(
        (total, line) => total.plus(line.returnAmount),
        new Amount(0),
      )
      const updatedReturnAmount = previousReturnAmount.plus(returnAmount)
      const remainingPayable = originalTotalPayable.minus(updatedReturnAmount)

      if (remainingPayable.isNegative()) {
        throw new Error('Return value cannot exceed the original receipt total.')
      }

      const requiredRefund = Decimal.max(
        originalAmountPaid.minus(remainingPayable),
        new Amount(0),
      )
      const refundAmount = requiredRefund.minus(previousRefundAmount)

      if (refundAmount.isNegative() || refundAmount.gt(returnAmount)) {
        throw new Error('Calculated refund does not reconcile with the return.')
      }

      if (
        input.refundMethod &&
        !supportedPaymentMethods.includes(input.refundMethod)
      ) {
        throw new Error('Select a supported refund method.')
      }

      const now = new Date().toISOString()
      const returnLines: SaleReturnLine[] = preparedLines.map((line) => ({
        id: crypto.randomUUID(),
        returnId,
        saleLineId: line.source.id,
        productId: line.source.productId,
        productNameSnapshot: line.source.productNameSnapshot,
        skuSnapshot: line.source.skuSnapshot,
        quantity: line.quantity.toFixed(6),
        unitSnapshot: line.source.unitSnapshot,
        returnAmount: line.returnAmount.toFixed(2),
        costReturned: line.costReturned.toFixed(2),
      }))
      const saleReturn: SaleReturn = {
        id: returnId,
        saleId,
        reason,
        returnAmount: returnAmount.toFixed(2),
        refundAmount: refundAmount.toFixed(2),
        createdAt: now,
      }
      let refund: SaleRefund | undefined

      if (refundAmount.gt(0)) {
        if (!input.refundMethod) {
          throw new Error('Select a refund method for the amount due back.')
        }

        refund = {
          id: crypto.randomUUID(),
          saleId,
          returnId,
          amount: refundAmount.toFixed(2),
          method: input.refundMethod,
          createdAt: now,
        }
      }
      const stockMovements: StockMovement[] = []

      for (const line of preparedLines) {
        const product = await db.products.get(line.source.productId)

        if (!product) {
          throw new Error(
            `Product for ${line.source.productNameSnapshot} no longer exists; stock cannot be restored.`,
          )
        }

        if (product.stockUnit !== line.source.unitSnapshot) {
          throw new Error(
            `Stock unit for ${line.source.productNameSnapshot} changed after the sale; stock cannot be restored automatically.`,
          )
        }

        const valuation = await getInventoryValuation(product.id)
        const updatedValuation = receiveStockAtLandedCost(
          valuation,
          line.quantity.toFixed(6),
          line.costReturned.toFixed(2),
        )

        await db.inventoryValuations.put({
          productId: product.id,
          inventoryValue: updatedValuation.inventoryValue,
          status: updatedValuation.status,
          updatedAt: now,
        })

        stockMovements.push({
          id: crypto.randomUUID(),
          productId: product.id,
          movementType: 'sale_return',
          quantityDelta: line.quantity.toFixed(6),
          unit: line.source.unitSnapshot,
          referenceType: 'sales_return',
          referenceId: returnId,
          reason: `Return for ${invoice.receiptCode}: ${reason}`,
          occurredAt: now,
          createdAt: now,
        })
      }

      const totalRefunded = previousRefundAmount.plus(refundAmount)
      const netAmountPaid = originalAmountPaid.minus(totalRefunded)
      const balanceDue = Decimal.max(
        remainingPayable.minus(netAmountPaid),
        new Amount(0),
      )
      const returnedQuantityByLine = new Map(lineTotals)

      for (const line of preparedLines) {
        const total = returnedQuantityByLine.get(line.source.id) ?? {
          quantity: new Amount(0),
          returnAmount: new Amount(0),
          costReturned: new Amount(0),
        }
        total.quantity = total.quantity.plus(line.quantity)
        returnedQuantityByLine.set(line.source.id, total)
      }

      const fullyReturned = saleLines.every((line) => {
        const soldQuantity = parseQuantity(line.quantity, 'Stored sale quantity')
        return (
          returnedQuantityByLine.get(line.id)?.quantity.equals(soldQuantity) ??
          false
        )
      })
      const updatedInvoice: SalesInvoice = {
        ...invoice,
        status: fullyReturned ? 'returned' : 'partially_returned',
        returnedAmount: updatedReturnAmount.toFixed(2),
        refundedAmount: totalRefunded.toFixed(2),
        balanceDue: balanceDue.toFixed(2),
      }

      await db.salesInvoices.put(updatedInvoice)
      await db.saleReturns.add(saleReturn)
      await db.saleReturnLines.bulkAdd(returnLines)

      if (refund) {
        await db.saleRefunds.add(refund)
      }

      await db.stockMovements.bulkAdd(stockMovements)

      return {
        invoice: updatedInvoice,
        saleReturn,
        lines: returnLines,
        refund,
        stockMovements,
      }
    },
  )
}
