export type PricingTargetKind = 'gross_margin' | 'fixed_profit'

export interface ProductPricingPolicy {
  productId: string
  targetKind: PricingTargetKind
  targetValue: string
  minimumSellingPrice?: string
  manualSellingPrice?: string
  updatedAt: string
}