import type { PaymentMethod } from './sales'

export type OperatingExpenseCategory =
  | 'rent'
  | 'utilities'
  | 'wages'
  | 'transport'
  | 'maintenance'
  | 'office_supplies'
  | 'marketing'
  | 'bank_charges'
  | 'other'

export interface OperatingExpense {
  id: string
  expenseDate: string
  category: OperatingExpenseCategory
  description: string
  payee?: string
  amount: string
  paymentMethod: PaymentMethod
  createdAt: string
}
