import Decimal from 'decimal.js'
import { db } from './localDb'
import { issueStockAtAverageCost, type InventoryValuationState } from './weightedAverage'
import type {
  PurchaseReturn,
  PurchaseReturnLine,
  SupplierCredit,
} from '../types/purchase'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const moneyPattern = /^\d+(?:\.\d{1,2})?$/

export interface PostPurchaseReturnLineInput {
  purchaseLineId: string
  quantity: string
}

export interface PostPurchaseReturnInput {
  id: string
  purchaseId: string
  reason: string
  lines: PostPurchaseReturnLineInput[]
}

export interface PostPurchaseReturnResult {
  purchaseReturn: PurchaseReturn
  lines: PurchaseReturnLine[]
  credit: SupplierCredit
  movementIds: string[]
  wasDuplicate: boolean
}

function parseQuantity(value: string, fieldName: string): Decimal {
  const clean = value.trim()
  if (!quantityPattern.test(clean)) {
    throw new Error(`${fieldName} must have up to 6 decimal places.`)
  }
  const quantity = new Amount(clean)
  if (!quantity.isFinite() || !quantity.gt(0)) {
    throw new Error(`${fieldName} must be greater than zero.`)
  }
  return quantity
}

function parseMoney(value: string, fieldName: string): Decimal {
  const clean = value.trim()
  if (!moneyPattern.test(clean)) {
    throw new Error(`${fieldName} must have up to 2 decimal places.`)
  }
  const amount = new Amount(clean)
  if (!amount.isFinite() || amount.isNegative()) {
    throw new Error(`${fieldName} cannot be negative.`)
  }
  return amount
}

async function getValuationState(
  productId: string,
): Promise<InventoryValuationState> {
  const [movements, saved] = await Promise.all([
    db.stockMovements.where('productId').equals(productId).toArray(),
    db.inventoryValuations.get(productId),
  ])
  const quantity = movements.reduce(
    (total, movement) => total.plus(new Amount(movement.quantityDelta)),
    new Amount(0),
  )
  return {
    quantityOnHand: quantity.toFixed(6),
    inventoryValue: saved?.inventoryValue ?? '0.00',
    status: saved?.status ?? 'valued',
  }
}

export async function postPurchaseReturn(
  input: PostPurchaseReturnInput,
): Promise<PostPurchaseReturnResult> {
  const id = input.id.trim()
  const purchaseId = input.purchaseId.trim()
  const reason = input.reason.trim()
  if (!id) throw new Error('Purchase return ID is required.')
  if (!purchaseId) throw new Error('Purchase ID is required.')
  if (!reason) throw new Error('Enter a reason for the purchase return.')
  if (input.lines.length === 0) {
    throw new Error('Add at least one purchase line to return.')
  }

  const seen = new Set<string>()
  for (const line of input.lines) {
    const lineId = line.purchaseLineId.trim()
    if (!lineId || seen.has(lineId)) {
      throw new Error('Purchase return line IDs must be unique.')
    }
    seen.add(lineId)
    parseQuantity(line.quantity, 'Return quantity')
  }

  return db.transaction(
    'rw',
    [
      db.purchases,
      db.purchaseLines,
      db.suppliers,
      db.purchaseReturns,
      db.purchaseReturnLines,
      db.supplierCredits,
      db.products,
      db.stockMovements,
      db.inventoryValuations,
    ],
    async () => {
      const existing = await db.purchaseReturns.get(id)
      if (existing) {
        const [existingLines, existingCredit] = await Promise.all([
          db.purchaseReturnLines.where('returnId').equals(id).toArray(),
          db.supplierCredits.where('returnId').equals(id).first(),
        ])
        if (
          existing.purchaseId !== purchaseId ||
          existing.reason !== reason ||
          existingLines.length !== input.lines.length
        ) {
          throw new Error(
            'This purchase return ID has already been used for different data.',
          )
        }
        for (const requested of input.lines) {
          const stored = existingLines.find(
            (line) => line.purchaseLineId === requested.purchaseLineId,
          )
          if (
            !stored ||
            !parseQuantity(stored.quantity, 'Stored return quantity').equals(
              parseQuantity(requested.quantity, 'Return quantity'),
            )
          ) {
            throw new Error(
              'This purchase return ID has already been used for different data.',
            )
          }
        }
        if (!existingCredit) throw new Error('Purchase return credit is missing.')
        const movementIds = (
          await db.stockMovements
            .where('referenceId')
            .equals(id)
            .toArray()
        ).map((movement) => movement.id)
        return {
          purchaseReturn: existing,
          lines: existingLines,
          credit: existingCredit,
          movementIds,
          wasDuplicate: true,
        }
      }

      const purchase = await db.purchases.get(purchaseId)
      if (!purchase || purchase.status !== 'posted') {
        throw new Error('Posted purchase not found.')
      }
      if (!purchase.supplierId) {
        throw new Error('Purchase has no linked supplier account.')
      }
      const supplier = await db.suppliers.get(purchase.supplierId)
      if (!supplier) throw new Error('Purchase supplier account not found.')

      const purchaseLines = await db.purchaseLines
        .where('purchaseId')
        .equals(purchaseId)
        .toArray()
      const purchaseLineById = new Map(
        purchaseLines.map((line) => [line.id, line]),
      )
      const priorReturns = await db.purchaseReturns
        .where('purchaseId')
        .equals(purchaseId)
        .toArray()
      const priorIds = priorReturns.map((saleReturn) => saleReturn.id)
      const priorReturnLines =
        priorIds.length === 0
          ? []
          : await db.purchaseReturnLines
              .where('returnId')
              .anyOf(priorIds)
              .toArray()
      const priorByLine = new Map<string, Decimal>()
      for (const line of priorReturnLines) {
        priorByLine.set(
          line.purchaseLineId,
          (priorByLine.get(line.purchaseLineId) ?? new Amount(0)).plus(
            parseQuantity(line.quantity, 'Stored purchase return quantity'),
          ),
        )
      }

      const returnLines: PurchaseReturnLine[] = []
      let totalCredit = new Amount(0)
      let totalCostRemoved = new Amount(0)
      const movements: Array<{
        id: string
        productId: string
        quantityDelta: string
        unit: string
        reason: string
        state: InventoryValuationState
        costRemoved: Decimal
      }> = []

      for (const requested of input.lines) {
        const purchaseLine = purchaseLineById.get(requested.purchaseLineId)
        if (!purchaseLine) {
          throw new Error('A selected purchase line does not belong to this purchase.')
        }
        const product = await db.products.get(purchaseLine.productId)
        if (!product) throw new Error('Returned product not found.')
        if (product.stockUnit !== purchaseLine.stockUnitSnapshot) {
          throw new Error(
            `Stock unit for ${product.shopNameEn} changed after the purchase.`,
          )
        }

        const quantity = parseQuantity(requested.quantity, 'Return quantity')
        const purchasedQuantity = parseQuantity(
          purchaseLine.quantityStockUnit,
          'Stored purchased stock quantity',
        )
        const alreadyReturned =
          priorByLine.get(purchaseLine.id) ?? new Amount(0)
        const remaining = purchasedQuantity.minus(alreadyReturned)
        if (quantity.gt(remaining)) {
          throw new Error(
            `Return quantity cannot exceed the remaining purchased quantity for ${product.shopNameEn}.`,
          )
        }

        const lineExTax = parseMoney(
          purchaseLine.lineValueExcludingTax,
          'Purchase line value',
        )
        const lineTax = parseMoney(
          purchaseLine.purchaseTaxAmount,
          'Purchase tax',
        )
        const recoverableTax = parseMoney(
          purchaseLine.recoverableTaxAmount,
          'Recoverable tax',
        )
        const payableOnLine = lineExTax.plus(lineTax.minus(recoverableTax))
        const creditAmount = payableOnLine
          .times(quantity)
          .div(purchasedQuantity)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        totalCredit = totalCredit.plus(creditAmount)

        const state = await getValuationState(product.id)
        if (state.status !== 'valued') {
          throw new Error(
            `Assign an opening value before returning ${product.shopNameEn}.`,
          )
        }
        const issued = issueStockAtAverageCost(state, quantity.toFixed(6))
        const costRemoved = parseMoney(
          issued.costOfGoods,
          'Returned purchase stock cost',
        )
        totalCostRemoved = totalCostRemoved.plus(costRemoved)

        returnLines.push({
          id: crypto.randomUUID(),
          returnId: id,
          purchaseLineId: purchaseLine.id,
          productId: product.id,
          productNameSnapshot: product.shopNameEn,
          skuSnapshot: purchaseLine.productId
            ? (await db.products.get(purchaseLine.productId))?.sku ?? ''
            : '',
          quantity: quantity.toFixed(6),
          unitSnapshot: product.stockUnit,
          creditAmount: creditAmount.toFixed(2),
          costRemoved: costRemoved.toFixed(2),
        })
        movements.push({
          id: crypto.randomUUID(),
          productId: product.id,
          quantityDelta: quantity.negated().toFixed(6),
          unit: product.stockUnit,
          reason: `Purchase return ${purchase.supplierInvoiceNumber ?? purchase.id}`,
          state: issued.state,
          costRemoved,
        })
      }

      const now = new Date().toISOString()
      const purchaseReturn: PurchaseReturn = {
        id,
        purchaseId,
        supplierId: purchase.supplierId,
        reason,
        creditAmount: totalCredit.toFixed(2),
        costRemoved: totalCostRemoved.toFixed(2),
        createdAt: now,
      }
      const credit: SupplierCredit = {
        id: crypto.randomUUID(),
        supplierId: purchase.supplierId,
        purchaseId,
        returnId: id,
        amount: totalCredit.toFixed(2),
        createdAt: now,
      }

      await db.purchaseReturns.add(purchaseReturn)
      await db.purchaseReturnLines.bulkAdd(returnLines)
      await db.supplierCredits.add(credit)
      for (const movement of movements) {
        await db.stockMovements.add({
          id: movement.id,
          productId: movement.productId,
          movementType: 'purchase_return',
          quantityDelta: movement.quantityDelta,
          unit: movement.unit,
          referenceType: 'purchase_return',
          referenceId: id,
          reason: movement.reason,
          occurredAt: now,
          createdAt: now,
        })
        await db.inventoryValuations.put({
          productId: movement.productId,
          inventoryValue: movement.state.inventoryValue,
          status: movement.state.status,
          updatedAt: now,
        })
      }

      return {
        purchaseReturn,
        lines: returnLines,
        credit,
        movementIds: movements.map((movement) => movement.id),
        wasDuplicate: false,
      }
    },
  )
}
