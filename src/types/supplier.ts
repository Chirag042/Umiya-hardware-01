import type { PaymentMethod } from './sales'

export interface Supplier {
  id: string
  name: string
  normalizedName: string
  phone?: string
  createdAt: string
  updatedAt: string
}

export interface SupplierPayment {
  id: string
  supplierId: string
  purchaseId: string
  amount: string
  method: PaymentMethod
  createdAt: string
}
