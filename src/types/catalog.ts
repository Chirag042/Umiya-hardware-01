export interface Category {
  id: string
  nameEn: string
  nameGu: string
  parentId?: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Brand {
  id: string
  name: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface ProductType {
  id: string
  name: string
  categoryId?: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Product {
  id: string
  originalName: string
  shopNameEn: string
  shopNameGu: string
  sku: string
  categoryId: string
  brandId?: string
  productTypeId?: string
  stockUnit: string
  purchaseUnit: string
  purchaseToStockFactor: string
  minimumStockQuantity: string
  weightPerPurchaseUnitKg?: string
  volumePerPurchaseUnitL?: string
  isArchived: boolean
  createdAt: string
  updatedAt: string
  manufacturerName?: string
  description?: string
}

export type StockMovementType =
  | 'opening'
  | 'adjustment'
  | 'purchase'
  | 'sale'
  | 'sale_return'
  | 'purchase_return'
  | 'damage'

export interface StockMovement {
  id: string
  productId: string
  movementType: StockMovementType
  quantityDelta: string
  unit: string
  referenceType?: string
  referenceId?: string
  reason?: string
  occurredAt: string
  createdAt: string
}