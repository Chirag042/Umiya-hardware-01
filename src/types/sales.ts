export type SalesInvoiceStatus = 'completed' | 'voided'

export type PaymentMethod =
  | 'cash'
  | 'upi'
  | 'card'
  | 'bank_transfer'
  | 'other'

export interface SalesInvoice {
  id: string
  receiptCode: string
  invoiceMode: 'non_gst_receipt'
  status: SalesInvoiceStatus
  customerName?: string
  customerPhone?: string
  subtotalBeforeDiscounts: string
  lineDiscountTotal: string
  subtotalAfterLineDiscounts: string
  invoiceDiscountTotal: string
  totalPayable: string
  amountPaid: string
  balanceDue: string
  totalCostOfGoods: string
  grossProfit: string
  createdAt: string
  voidedAt?: string
  voidReason?: string
}

export interface SalesLine {
  id: string
  invoiceId: string
  productId: string
  productNameSnapshot: string
  skuSnapshot: string
  quantity: string
  unitSnapshot: string
  unitPrice: string
  grossAmount: string
  lineDiscount: string
  invoiceDiscountShare: string
  netAmount: string
  unitCostSnapshot: string
  costOfGoods: string
  grossProfit: string
}

export interface SalePayment {
  id: string
  invoiceId: string
  amount: string
  method: PaymentMethod
  createdAt: string
}