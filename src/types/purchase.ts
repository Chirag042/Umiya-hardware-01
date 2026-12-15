export type PurchaseStatus = 'draft' | 'posted'

export type ExpenseAllocationMethod =
  | 'purchase_value'
  | 'quantity'
  | 'weight'
  | 'volume'
  | 'equal'
  | 'manual'

export interface Purchase {
  id: string
  supplierId?: string
  supplierName: string
  supplierInvoiceNumber?: string
  purchaseDate: string
  status: PurchaseStatus
  currency: 'INR'
  createdAt: string
  updatedAt: string
  postedAt?: string
}

export interface PurchaseLine {
  id: string
  purchaseId: string
  productId: string
  productNameSnapshot: string
  quantityPurchaseUnit: string
  purchaseUnitSnapshot: string
  stockUnitSnapshot: string
  purchaseToStockFactorSnapshot: string
  quantityStockUnit: string
  unitPriceExcludingTax: string
  lineValueExcludingTax: string
  purchaseTaxAmount: string
  recoverableTaxAmount: string
  allocatedExpenseAmount: string
  landedCostTotal: string
  landedCostPerStockUnit: string
}

export interface PurchaseExpense {
  id: string
  purchaseId: string
  description: string
  amount: string
  allocationMethod: ExpenseAllocationMethod
}

export interface ExpenseAllocation {
  id: string
  purchaseExpenseId: string
  purchaseLineId: string
  basisValue: string
  allocatedAmount: string
}