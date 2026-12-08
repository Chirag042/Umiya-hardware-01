export type InventoryValuationStatus = 'valued' | 'unvalued'

export interface InventoryValuation {
  // One current valuation record per product.
  productId: string

  // Keep this "0.00" when status is "unvalued";
  // status indicates that it is not a known zero cost.
  inventoryValue: string

  status: InventoryValuationStatus
  updatedAt: string
}