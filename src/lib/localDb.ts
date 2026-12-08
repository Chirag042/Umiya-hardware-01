import Dexie, { type Table } from 'dexie'
import type {
  Brand,
  Category,
  Product,
  ProductType,
  StockMovement,
} from '../types/catalog'
import type {
  ExpenseAllocation,
  Purchase,
  PurchaseExpense,
  PurchaseLine,
} from '../types/purchase'
import type { InventoryValuation } from '../types/inventory'
import type { ProductPricingPolicy } from '../types/pricing'
import type { SalePayment, SalesInvoice, SalesLine } from '../types/sales'

class UmiyaDatabase extends Dexie {
  categories!: Table<Category, string>
  brands!: Table<Brand, string>
  productTypes!: Table<ProductType, string>
  products!: Table<Product, string>
  stockMovements!: Table<StockMovement, string>
  purchases!: Table<Purchase, string>
  purchaseLines!: Table<PurchaseLine, string>
  purchaseExpenses!: Table<PurchaseExpense, string>
  expenseAllocations!: Table<ExpenseAllocation, string>
  inventoryValuations!: Table<InventoryValuation, string>
  pricingPolicies!: Table<ProductPricingPolicy, string>
  salesInvoices!: Table<SalesInvoice, string>
  salesLines!: Table<SalesLine, string>
  salePayments!: Table<SalePayment, string>

  constructor() {
    super('UmiyaHardware')

    this.version(1).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
    })

    this.version(2).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
    })

    this.version(3).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
      purchases: 'id, status, purchaseDate, supplierName, supplierInvoiceNumber',
      purchaseLines: 'id, purchaseId, productId',
      purchaseExpenses: 'id, purchaseId, allocationMethod',
      expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
    })

    this.version(4).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
      purchases: 'id, status, purchaseDate, supplierName, supplierInvoiceNumber',
      purchaseLines: 'id, purchaseId, productId',
      purchaseExpenses: 'id, purchaseId, allocationMethod',
      expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
      inventoryValuations: 'productId, status, updatedAt',
    })

    this.version(5).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
      purchases: 'id, status, purchaseDate, supplierName, supplierInvoiceNumber',
      purchaseLines: 'id, purchaseId, productId',
      purchaseExpenses: 'id, purchaseId, allocationMethod',
      expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
      inventoryValuations: 'productId, status, updatedAt',
      pricingPolicies: 'productId, targetKind, updatedAt',
    })

    this.version(6).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
      purchases: 'id, status, purchaseDate, supplierName, supplierInvoiceNumber',
      purchaseLines: 'id, purchaseId, productId',
      purchaseExpenses: 'id, purchaseId, allocationMethod',
      expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
      inventoryValuations: 'productId, status, updatedAt',
      pricingPolicies: 'productId, targetKind, updatedAt',
      salesInvoices: 'id, &receiptCode, status, createdAt, customerPhone',
      salesLines: 'id, invoiceId, productId',
      salePayments: 'id, invoiceId, method, createdAt',
    })
  }
}

export const db = new UmiyaDatabase()