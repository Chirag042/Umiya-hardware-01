import Decimal from 'decimal.js'
import { db } from './localDb'
import { allocatePurchaseExpense } from './expenseAllocation'
import {
  createEmptyValuation,
  createUnvaluedOpeningStock,
  receiveStockAtLandedCost,
  type InventoryValuationState,
} from './weightedAverage'
import type {
  ExpenseAllocationMethod,
  Purchase,
  PurchaseExpense,
  PurchaseLine,
} from '../types/purchase'
import type { Supplier } from '../types/supplier'
import { normalizeSupplierName } from './supplierFormatting'
import type { StockMovement } from '../types/catalog'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const quantityPattern = /^\d+(?:\.\d{1,6})?$/
const ratePattern = /^\d+(?:\.\d{1,4})?$/
const moneyPattern = /^\d+(?:\.\d{1,2})?$/

export interface PurchaseLineInput {
  id: string
  productId: string
  quantityPurchaseUnit: string
  unitPriceExcludingTax: string
  purchaseTaxAmount: string
  recoverableTaxAmount: string
}

export interface PurchaseExpenseInput {
  id: string
  description: string
  amount: string
  allocationMethod: ExpenseAllocationMethod
  manualAmountsByLine?: Record<string, string>
}

export interface PostPurchaseInput {
  /** Generate once for this purchase and retain it if retrying. */
  id: string
  supplierName: string
  supplierId?: string
  supplierInvoiceNumber?: string
  purchaseDate: string
  lines: PurchaseLineInput[]
  expenses: PurchaseExpenseInput[]
}

export interface PostPurchaseResult {
  purchase: Purchase
  purchaseLines: PurchaseLine[]
  stockMovements: StockMovement[]
}

function parseDecimal(
  value: string,
  pattern: RegExp,
  fieldName: string,
  mustBePositive: boolean,
): Decimal {
  const cleanValue = value.trim()

  if (!pattern.test(cleanValue)) {
    throw new Error(`${fieldName} has an invalid number of decimal places or format.`)
  }

  const parsed = new Amount(cleanValue)

  if (!parsed.isFinite() || (mustBePositive ? parsed.lte(0) : parsed.isNegative())) {
    throw new Error(
      mustBePositive
        ? `${fieldName} must be greater than zero.`
        : `${fieldName} cannot be negative.`,
    )
  }

  return parsed
}

function money(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function basisForExpense(
  method: ExpenseAllocationMethod,
  lineValue: Decimal,
  quantityStockUnit: Decimal,
  weightBasis: Decimal | undefined,
  volumeBasis: Decimal | undefined,
  manualAmount: string | undefined,
): string {
  switch (method) {
    case 'purchase_value':
      return lineValue.toFixed(2)
    case 'quantity':
      return quantityStockUnit.toFixed(6)
    case 'weight':
      return weightBasis?.toFixed(12) ?? ''
    case 'volume':
      return volumeBasis?.toFixed(12) ?? ''
    case 'equal':
      return '1'
    case 'manual':
      return manualAmount ?? '0'
  }
}

async function getValuationStateInTransaction(
  productId: string,
): Promise<InventoryValuationState> {
  const movements = await db.stockMovements
    .where('productId')
    .equals(productId)
    .toArray()

  const quantityOnHand = movements.reduce(
    (total, movement) => total.plus(new Amount(movement.quantityDelta)),
    new Amount(0),
  )

  if (quantityOnHand.isNegative()) {
    throw new Error(`Stock history for product ${productId} has a negative balance.`)
  }

  const savedValuation = await db.inventoryValuations.get(productId)

  if (savedValuation) {
    return {
      quantityOnHand: quantityOnHand.toFixed(6),
      inventoryValue: savedValuation.inventoryValue,
      status: savedValuation.status,
    }
  }

  if (quantityOnHand.isZero()) {
    return createEmptyValuation()
  }

  return createUnvaluedOpeningStock(quantityOnHand.toFixed(6))
}

export async function postPurchase(
  input: PostPurchaseInput,
): Promise<PostPurchaseResult> {
  const purchaseId = input.id.trim()
  const supplierName = input.supplierName.trim()
  const supplierInvoiceNumber = input.supplierInvoiceNumber?.trim() || undefined

  if (!purchaseId) {
    throw new Error('Purchase ID is required.')
  }

  if (!supplierName) {
    throw new Error('Supplier name is required.')
  }

  if (!input.purchaseDate || Number.isNaN(new Date(input.purchaseDate).getTime())) {
    throw new Error('A valid purchase date is required.')
  }

  if (input.lines.length === 0) {
    throw new Error('Add at least one product to the purchase.')
  }

  const lineIds = new Set<string>()

  for (const line of input.lines) {
    if (!line.id.trim() || lineIds.has(line.id)) {
      throw new Error('Purchase line IDs must be present and unique.')
    }

    lineIds.add(line.id)
  }

  const expenseIds = new Set<string>()

  for (const expense of input.expenses) {
    if (!expense.id.trim() || expenseIds.has(expense.id)) {
      throw new Error('Purchase expense IDs must be present and unique.')
    }

    expenseIds.add(expense.id)

    if (!expense.description.trim()) {
      throw new Error('Every additional expense needs a description.')
    }

    parseDecimal(expense.amount, moneyPattern, 'Expense amount', true)
  }

  return db.transaction<PostPurchaseResult>(
    'rw',
    [
      db.products,
      db.purchases,
      db.purchaseLines,
      db.purchaseExpenses,
      db.expenseAllocations,
      db.stockMovements,
      db.inventoryValuations,
      db.suppliers,
    ],
    async () => {
      if (await db.purchases.get(purchaseId)) {
        throw new Error('This purchase ID has already been used.')
      }

      const normalizedSupplierName = normalizeSupplierName(supplierName)
      let supplier: Supplier | undefined
      if (input.supplierId) {
        supplier = await db.suppliers.get(input.supplierId)
        if (
          !supplier ||
          supplier.normalizedName !== normalizedSupplierName
        ) {
          throw new Error('The selected supplier account does not match the supplier name.')
        }
      } else {
        supplier = await db.suppliers
          .where('normalizedName')
          .equals(normalizedSupplierName)
          .first()
      }

      if (!supplier) {
        const now = new Date().toISOString()
        supplier = {
          id: crypto.randomUUID(),
          name: supplierName,
          normalizedName: normalizedSupplierName,
          createdAt: now,
          updatedAt: now,
        }
        await db.suppliers.add(supplier)
      }

      const preparedLines = []

      for (const line of input.lines) {
        const product = await db.products.get(line.productId)

        if (!product || product.isArchived) {
          throw new Error('A selected product is missing or archived.')
        }

        const purchaseQuantity = parseDecimal(
          line.quantityPurchaseUnit,
          quantityPattern,
          'Purchase quantity',
          true,
        )

        const unitPrice = parseDecimal(
          line.unitPriceExcludingTax,
          ratePattern,
          'Unit price excluding tax',
          false,
        )

        const taxAmount = parseDecimal(
          line.purchaseTaxAmount,
          moneyPattern,
          'Purchase tax',
          false,
        )

        const recoverableTax = parseDecimal(
          line.recoverableTaxAmount,
          moneyPattern,
          'Recoverable tax',
          false,
        )

        if (recoverableTax.gt(taxAmount)) {
          throw new Error('Recoverable tax cannot exceed the purchase tax amount.')
        }

        const conversionFactor = parseDecimal(
          product.purchaseToStockFactor,
          quantityPattern,
          'Product purchase-to-stock conversion factor',
          true,
        )

        const quantityStockUnit = purchaseQuantity
          .times(conversionFactor)
          .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)

        if (quantityStockUnit.lte(0)) {
          throw new Error(
            `Converted stock quantity for ${product.shopNameEn} must be greater than zero.`,
          )
        }

        const lineValue = money(purchaseQuantity.times(unitPrice))
        const weightPerPurchaseUnit = product.weightPerPurchaseUnitKg
          ? parseDecimal(
              product.weightPerPurchaseUnitKg,
              quantityPattern,
              `Weight per purchase unit for ${product.shopNameEn}`,
              true,
            )
          : undefined
        const volumePerPurchaseUnit = product.volumePerPurchaseUnitL
          ? parseDecimal(
              product.volumePerPurchaseUnitL,
              quantityPattern,
              `Volume per purchase unit for ${product.shopNameEn}`,
              true,
            )
          : undefined

        preparedLines.push({
          input: line,
          product,
          purchaseQuantity,
          unitPrice,
          taxAmount: money(taxAmount),
          recoverableTax: money(recoverableTax),
          quantityStockUnit,
          lineValue,
          weightBasis: weightPerPurchaseUnit?.times(purchaseQuantity),
          volumeBasis: volumePerPurchaseUnit?.times(purchaseQuantity),
        })
      }

      const allocatedByLineId = new Map<string, Decimal>()
      const expenseRecords: PurchaseExpense[] = []
      const allocationRecords = []

      for (const expense of input.expenses) {
        const allocationInputs = preparedLines.map((line) => ({
          lineId: line.input.id,
          purchaseValue: line.lineValue.toFixed(2),
          quantity: line.quantityStockUnit.toFixed(6),
          weight: line.weightBasis?.toFixed(12),
          volume: line.volumeBasis?.toFixed(12),
          manualAmount: expense.manualAmountsByLine?.[line.input.id] ?? '0',
        }))

        const allocations = allocatePurchaseExpense(
          expense.amount,
          expense.allocationMethod,
          allocationInputs,
        )

        expenseRecords.push({
          id: expense.id,
          purchaseId,
          description: expense.description.trim(),
          amount: money(new Amount(expense.amount)).toFixed(2),
          allocationMethod: expense.allocationMethod,
        })

        for (const allocation of allocations) {
          const allocatedAmount = new Amount(allocation.allocatedAmount)
          const lineTotal =
            allocatedByLineId.get(allocation.lineId) ?? new Amount(0)

          allocatedByLineId.set(
            allocation.lineId,
            lineTotal.plus(allocatedAmount),
          )

          const prepared = preparedLines.find(
            (line) => line.input.id === allocation.lineId,
          )

          if (!prepared) {
            throw new Error(
              'An expense allocation references an unknown purchase line.',
            )
          }

          const manualAmount =
            expense.manualAmountsByLine?.[allocation.lineId]

          allocationRecords.push({
            id: crypto.randomUUID(),
            purchaseExpenseId: expense.id,
            purchaseLineId: allocation.lineId,
            basisValue: basisForExpense(
              expense.allocationMethod,
              prepared.lineValue,
              prepared.quantityStockUnit,
              prepared.weightBasis,
              prepared.volumeBasis,
              manualAmount,
            ),
            allocatedAmount: allocatedAmount.toFixed(2),
          })
        }
      }

      const now = new Date().toISOString()

      const purchaseLines: PurchaseLine[] = preparedLines.map((line) => {
        const allocatedExpense =
          allocatedByLineId.get(line.input.id) ?? new Amount(0)

        const nonRecoverableTax = line.taxAmount.minus(line.recoverableTax)

        const landedCostTotal = money(
          line.lineValue
            .plus(nonRecoverableTax)
            .plus(allocatedExpense),
        )

        const landedCostPerStockUnit = landedCostTotal
          .div(line.quantityStockUnit)
          .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)

        return {
          id: line.input.id,
          purchaseId,
          productId: line.product.id,
          productNameSnapshot: line.product.shopNameEn,
          quantityPurchaseUnit: line.purchaseQuantity.toFixed(6),
          purchaseUnitSnapshot: line.product.purchaseUnit,
          stockUnitSnapshot: line.product.stockUnit,
          purchaseToStockFactorSnapshot: line.product.purchaseToStockFactor,
          quantityStockUnit: line.quantityStockUnit.toFixed(6),
          unitPriceExcludingTax: line.unitPrice.toFixed(4),
          lineValueExcludingTax: line.lineValue.toFixed(2),
          purchaseTaxAmount: line.taxAmount.toFixed(2),
          recoverableTaxAmount: line.recoverableTax.toFixed(2),
          allocatedExpenseAmount: money(allocatedExpense).toFixed(2),
          landedCostTotal: landedCostTotal.toFixed(2),
          landedCostPerStockUnit: landedCostPerStockUnit.toFixed(6),
        }
      })

      const purchase: Purchase = {
        id: purchaseId,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierInvoiceNumber,
        purchaseDate: input.purchaseDate,
        status: 'posted',
        currency: 'INR',
        createdAt: now,
        updatedAt: now,
        postedAt: now,
      }

      const stockMovements: StockMovement[] = preparedLines.map((line) => ({
        id: crypto.randomUUID(),
        productId: line.product.id,
        movementType: 'purchase',
        quantityDelta: line.quantityStockUnit.toFixed(6),
        unit: line.product.stockUnit,
        referenceType: 'purchase',
        referenceId: purchaseId,
        reason: `Purchase ${supplierInvoiceNumber ?? purchaseId}`,
        occurredAt: now,
        createdAt: now,
      }))

      const receiptByProduct = new Map<
        string,
        { quantity: Decimal; landedCost: Decimal }
      >()

      for (const line of purchaseLines) {
        const receipt = receiptByProduct.get(line.productId) ?? {
          quantity: new Amount(0),
          landedCost: new Amount(0),
        }

        receipt.quantity = receipt.quantity.plus(line.quantityStockUnit)
        receipt.landedCost = receipt.landedCost.plus(line.landedCostTotal)
        receiptByProduct.set(line.productId, receipt)
      }

      for (const [productId, receipt] of receiptByProduct) {
        const currentValuation = await getValuationStateInTransaction(productId)

        const updatedValuation = receiveStockAtLandedCost(
          currentValuation,
          receipt.quantity.toFixed(6),
          receipt.landedCost.toFixed(2),
        )

        await db.inventoryValuations.put({
          productId,
          inventoryValue: updatedValuation.inventoryValue,
          status: updatedValuation.status,
          updatedAt: now,
        })
      }

      await db.purchases.add(purchase)
      await db.purchaseLines.bulkAdd(purchaseLines)

      if (expenseRecords.length > 0) {
        await db.purchaseExpenses.bulkAdd(expenseRecords)
      }

      if (allocationRecords.length > 0) {
        await db.expenseAllocations.bulkAdd(allocationRecords)
      }

      await db.stockMovements.bulkAdd(stockMovements)

      return { purchase, purchaseLines, stockMovements }
    },
  )
}