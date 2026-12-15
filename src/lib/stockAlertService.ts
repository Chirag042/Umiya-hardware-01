import Decimal from 'decimal.js'
import { db } from './localDb'
import type { Product } from '../types/catalog'
import type { InventoryValuation } from '../types/inventory'

const Quantity = Decimal.clone({ precision: 40 })
const quantityPattern = /^\d+(?:\.\d{1,6})?$/

export type StockAlertStatus = 'out' | 'low' | 'ok'

export interface StockAlert {
  productId: string
  productName: string
  sku: string
  stockUnit: string
  quantityOnHand: string
  minimumStockQuantity: string
  shortage: string
  status: StockAlertStatus
  valuationStatus: 'valued' | 'unvalued'
}

export function calculateStockAlert(
  product: Product,
  quantityOnHand: string,
  valuation?: InventoryValuation,
): StockAlert {
  if (!quantityPattern.test(quantityOnHand)) {
    throw new Error('Stored stock quantity is invalid.')
  }
  if (!quantityPattern.test(product.minimumStockQuantity)) {
    throw new Error(`Minimum stock for ${product.shopNameEn} is invalid.`)
  }

  const onHand = new Quantity(quantityOnHand)
  const minimum = new Quantity(product.minimumStockQuantity)
  if (!onHand.isFinite() || onHand.isNegative()) {
    throw new Error('Stored stock quantity cannot be negative.')
  }
  if (!minimum.isFinite()) {
    throw new Error(`Minimum stock for ${product.shopNameEn} is invalid.`)
  }

  const shortage = Decimal.max(minimum.minus(onHand), 0)
  const status: StockAlertStatus =
    onHand.isZero() ? 'out' : shortage.gt(0) ? 'low' : 'ok'

  return {
    productId: product.id,
    productName: product.shopNameEn,
    sku: product.sku,
    stockUnit: product.stockUnit,
    quantityOnHand: onHand.toFixed(6),
    minimumStockQuantity: minimum.toFixed(6),
    shortage: shortage.toFixed(6),
    status,
    valuationStatus: valuation?.status ?? 'valued',
  }
}

export async function getStockAlerts(
  includeHealthy = false,
): Promise<StockAlert[]> {
  const products = await db.products
    .filter((product) => !product.isArchived)
    .toArray()
  const [movements, valuations] = await Promise.all([
    db.stockMovements.toArray(),
    db.inventoryValuations.toArray(),
  ])

  const movementTotals = new Map<string, Decimal>()
  for (const movement of movements) {
    const quantity = new Quantity(movement.quantityDelta)
    if (!quantity.isFinite()) {
      throw new Error('Stored stock movement quantity is invalid.')
    }
    movementTotals.set(
      movement.productId,
      (movementTotals.get(movement.productId) ?? new Quantity(0)).plus(quantity),
    )
  }
  const valuationByProduct = new Map(
    valuations.map((valuation) => [valuation.productId, valuation]),
  )

  const alerts = products.map((product) =>
    calculateStockAlert(
      product,
      (movementTotals.get(product.id) ?? new Quantity(0)).toFixed(6),
      valuationByProduct.get(product.id),
    ),
  )

  return alerts
    .filter((alert) => includeHealthy || alert.status !== 'ok')
    .sort((left, right) => {
      const rank = (status: StockAlertStatus) =>
        status === 'out' ? 0 : status === 'low' ? 1 : 2
      return (
        rank(left.status) - rank(right.status) ||
          new Quantity(right.shortage).comparedTo(left.shortage) ||
        left.productName.localeCompare(right.productName)
      )
    })
}
