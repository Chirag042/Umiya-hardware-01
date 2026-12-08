import Decimal from 'decimal.js'
import { db } from './localDb'
import type { StockMovement, StockMovementType } from '../types/catalog'

const Quantity = Decimal.clone({ precision: 40 })
const quantityPattern = /^[+-]?\d+(?:\.\d{1,6})?$/

export interface RecordStockMovementInput {
  id?: string
  productId: string
  movementType: StockMovementType
  quantityDelta: string
  unit: string
  referenceType?: string
  referenceId?: string
  reason?: string
  occurredAt?: string
}

function parseQuantity(value: string): Decimal {
  const cleanValue = value.trim()

  if (!quantityPattern.test(cleanValue)) {
    throw new Error('Quantity must be a decimal with up to 6 fractional digits.')
  }

  const quantity = new Quantity(cleanValue)

  if (!quantity.isFinite() || quantity.isZero()) {
    throw new Error('Quantity must not be zero.')
  }

  return quantity
}

function validateDirection(type: StockMovementType, delta: Decimal): void {
  if (
    (type === 'opening' ||
      type === 'purchase' ||
      type === 'sale_return') &&
    !delta.isPositive()
  ) {
    throw new Error(`${type} movements must add stock.`)
  }

  if (
    (type === 'sale' ||
      type === 'purchase_return' ||
      type === 'damage') &&
    !delta.isNegative()
  ) {
    throw new Error(`${type} movements must remove stock.`)
  }
}

async function balanceInTransaction(productId: string): Promise<Decimal> {
  const movements = await db.stockMovements
    .where('productId')
    .equals(productId)
    .toArray()

  return movements.reduce(
    (total, movement) => total.plus(new Quantity(movement.quantityDelta)),
    new Quantity(0),
  )
}

export async function getStockBalance(productId: string): Promise<string> {
  const product = await db.products.get(productId)

  if (!product) {
    throw new Error('Product not found.')
  }

  const balance = await balanceInTransaction(productId)
  return balance.toString()
}

export async function recordStockMovement(
  input: RecordStockMovementInput,
): Promise<{ movement: StockMovement; balance: string }> {
  const delta = parseQuantity(input.quantityDelta)
  validateDirection(input.movementType, delta)

  const unit = input.unit.trim()
  if (!unit) {
    throw new Error('A stock unit is required.')
  }

  const reason = input.reason?.trim() || undefined
  if (
    (input.movementType === 'adjustment' ||
      input.movementType === 'damage') &&
    !reason
  ) {
    throw new Error('A reason is required for adjustments and damage.')
  }

  const needsReference = [
    'purchase',
    'sale',
    'sale_return',
    'purchase_return',
  ].includes(input.movementType)

  if (needsReference && (!input.referenceType || !input.referenceId)) {
    throw new Error(`${input.movementType} movements must reference a transaction.`)
  }

  const occurredDate = input.occurredAt
    ? new Date(input.occurredAt)
    : new Date()

  if (Number.isNaN(occurredDate.getTime())) {
    throw new Error('The movement date is invalid.')
  }

  const movementId = input.id ?? crypto.randomUUID()
  const occurredAt = occurredDate.toISOString()

  return db.transaction(
    'rw',
    db.products,
    db.stockMovements,
    async () => {
      const product = await db.products.get(input.productId)

      if (!product) {
        throw new Error('Product not found.')
      }

      if (unit !== product.stockUnit) {
        throw new Error(`Use the product stock unit: ${product.stockUnit}.`)
      }

      const existing = await db.stockMovements.get(movementId)

      if (existing) {
        const sameRequest =
          existing.productId === input.productId &&
          existing.movementType === input.movementType &&
          new Quantity(existing.quantityDelta).equals(delta) &&
          existing.unit === unit &&
          existing.referenceType === input.referenceType &&
          existing.referenceId === input.referenceId &&
          existing.reason === reason &&
          existing.occurredAt === occurredAt
          
        if (input.movementType === 'opening') {
          const priorMovementCount = await db.stockMovements
            .where('productId')
            .equals(input.productId)
            .count()

          if (priorMovementCount > 0) {
            throw new Error(
              'Opening stock must be the first movement. Use an adjustment to correct stock afterward.',
            )
          }
        }
          

        if (!sameRequest) {
          throw new Error('This movement ID has already been used for different data.')
        }

        const currentBalance = await balanceInTransaction(input.productId)
        return { movement: existing, balance: currentBalance.toString() }
      }

      const currentBalance = await balanceInTransaction(input.productId)
      const nextBalance = currentBalance.plus(delta)

      if (nextBalance.isNegative()) {
        throw new Error('This movement would make stock negative.')
      }

      const now = new Date().toISOString()
      const movement: StockMovement = {
        id: movementId,
        productId: input.productId,
        movementType: input.movementType,
        quantityDelta: delta.toString(),
        unit,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        reason,
        occurredAt,
        createdAt: now,
      }

      await db.stockMovements.add(movement)

      return { movement, balance: nextBalance.toString() }
    },
  )
}