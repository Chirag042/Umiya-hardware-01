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

export interface PurchaseReturn {
  id: string
  purchaseId: string
  supplierId: string
  reason: string
  creditAmount: string
  costRemoved: string
  createdAt: string
}

export interface PurchaseReturnLine {
  id: string
  returnId: string
  purchaseLineId: string
  productId: string
  productNameSnapshot: string
  skuSnapshot: string
  quantity: string
  unitSnapshot: string
  creditAmount: string
  costRemoved: string
}

export interface SupplierCredit {
  id: string
  supplierId: string
  purchaseId: string
  returnId: string
  amount: string
  createdAt: string
}