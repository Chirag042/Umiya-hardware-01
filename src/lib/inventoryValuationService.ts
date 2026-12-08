import Decimal from 'decimal.js'
import { db } from './localDb'
import type { InventoryValuation } from '../types/inventory'
import {
  assignOpeningValue,
  createEmptyValuation,
  createUnvaluedOpeningStock,
  getAverageUnitCost,
  receiveStockAtLandedCost,
  type InventoryValuationState,
} from './weightedAverage'

const Quantity = Decimal.clone({ precision: 40 })

function noOpeningCostRecord(): InventoryValuation {
  return {
    productId: '',
    inventoryValue: '0.00',
    status: 'unvalued',
    updatedAt: new Date().toISOString(),
  }
}

export async function getLedgerQuantity(productId: string): Promise<string> {
  const movements = await db.stockMovements
    .where('productId')
    .equals(productId)
    .toArray()

  const quantity = movements.reduce(
    (total, movement) => total.plus(new Quantity(movement.quantityDelta)),
    new Quantity(0),
  )

  if (quantity.isNegative()) {
    throw new Error('Stock movement history contains a negative balance.')
  }

  return quantity.toFixed(6)
}

export async function getInventoryValuation(
  productId: string,
): Promise<InventoryValuationState> {
  const product = await db.products.get(productId)

  if (!product) {
    throw new Error('Product not found.')
  }

  const quantityOnHand = await getLedgerQuantity(productId)
  const saved = await db.inventoryValuations.get(productId)

  if (saved) {
    return {
      quantityOnHand,
      inventoryValue: saved.inventoryValue,
      status: saved.status,
    }
  }

  const quantity = new Quantity(quantityOnHand)

  if (quantity.isZero()) {
    return {
      quantityOnHand: '0.000000',
      inventoryValue: '0.00',
      status: 'valued',
    }
  }

  return createUnvaluedOpeningStock(quantityOnHand)
}

export async function initializeValuation(
  productId: string,
  openingInventoryValue?: string,
): Promise<InventoryValuationState> {
  const existing = await db.inventoryValuations.get(productId)

  if (existing) {
    return getInventoryValuation(productId)
  }

  const quantityOnHand = await getLedgerQuantity(productId)

  let state: InventoryValuationState

  if (new Quantity(quantityOnHand).isZero()) {
    state = createEmptyValuation()
  } else if (openingInventoryValue === undefined) {
    state = createUnvaluedOpeningStock(quantityOnHand)
  } else {
    state = assignOpeningValue(
      createUnvaluedOpeningStock(quantityOnHand),
      openingInventoryValue,
    )
  }

  await db.inventoryValuations.put({
    productId,
    inventoryValue: state.inventoryValue,
    status: state.status,
    updatedAt: new Date().toISOString(),
  })

  return state
}

export async function assignOpeningInventoryValue(
  productId: string,
  openingInventoryValue: string,
): Promise<InventoryValuationState> {
  return db.transaction(
    'rw',
    [
      db.products,
      db.stockMovements,
      db.inventoryValuations,
    ],
    async () => {
      const product = await db.products.get(productId)

      if (!product) {
        throw new Error('Product not found.')
      }

      const quantityOnHand = await getLedgerQuantity(productId)

      if (new Quantity(quantityOnHand).isZero()) {
        throw new Error('Cannot assign an opening value when stock quantity is zero.')
      }

      const existing = await db.inventoryValuations.get(productId)

      if (existing?.status === 'valued') {
        throw new Error('This product already has an inventory value.')
      }

      const state = assignOpeningValue(
        createUnvaluedOpeningStock(quantityOnHand),
        openingInventoryValue,
      )

      await db.inventoryValuations.put({
        productId,
        inventoryValue: state.inventoryValue,
        status: 'valued',
        updatedAt: new Date().toISOString(),
      })

      return state
    },
  )
}

export async function addPurchaseReceiptToValuation(
  productId: string,
  receivedQuantity: string,
  landedCostTotal: string,
): Promise<InventoryValuationState> {
  return db.transaction(
    'rw',
    [
      db.products,
      db.inventoryValuations,
      db.stockMovements,
    ],
    async () => {
      const product = await db.products.get(productId)

      if (!product) {
        throw new Error('Product not found.')
      }

      const current = await getInventoryValuation(productId)

      const updated = receiveStockAtLandedCost(
        current,
        receivedQuantity,
        landedCostTotal,
      )

      await db.inventoryValuations.put({
        productId,
        inventoryValue: updated.inventoryValue,
        status: updated.status,
        updatedAt: new Date().toISOString(),
      })

      return updated
    },
  )
}

export async function getCurrentAverageCost(
  productId: string,
): Promise<string | null> {
  const state = await getInventoryValuation(productId)
  return getAverageUnitCost(state)
}

export function getEmptyValuationErrorShape(): InventoryValuation {
  return noOpeningCostRecord()
}