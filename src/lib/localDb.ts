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
  PurchaseReturn,
  PurchaseReturnLine,
  SupplierCredit,
} from '../types/purchase'
import type { InventoryValuation } from '../types/inventory'
import type { ProductPricingPolicy } from '../types/pricing'
import type { Customer } from '../types/customer'
import type { OperatingExpense } from '../types/operatingExpense'
import type { Supplier, SupplierPayment } from '../types/supplier'
import { normalizeSupplierName } from './supplierFormatting'
import {
  normalizeCustomerName,
  normalizeCustomerPhone,
} from './customerFormatting'
import type {
  SalePayment,
  SaleRefund,
  SaleReturn,
  SaleReturnLine,
  SalesInvoice,
  SalesLine,
} from '../types/sales'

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
  saleReturns!: Table<SaleReturn, string>
  saleReturnLines!: Table<SaleReturnLine, string>
  saleRefunds!: Table<SaleRefund, string>
  customers!: Table<Customer, string>
  operatingExpenses!: Table<OperatingExpense, string>
  suppliers!: Table<Supplier, string>
  supplierPayments!: Table<SupplierPayment, string>
  purchaseReturns!: Table<PurchaseReturn, string>
  purchaseReturnLines!: Table<PurchaseReturnLine, string>
  supplierCredits!: Table<SupplierCredit, string>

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

    this.version(7).stores({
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
      saleReturns: 'id, saleId, createdAt',
      saleReturnLines: 'id, returnId, saleLineId, productId',
      saleRefunds: 'id, saleId, returnId, createdAt',
    })

    this.version(8)
      .stores({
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
        salesInvoices:
          'id, &receiptCode, status, customerId, createdAt, customerPhone',
        salesLines: 'id, invoiceId, productId',
        salePayments: 'id, invoiceId, method, createdAt',
        saleReturns: 'id, saleId, createdAt',
        saleReturnLines: 'id, returnId, saleLineId, productId',
        saleRefunds: 'id, saleId, returnId, createdAt',
        customers: 'id, name, normalizedName, phone, &normalizedPhone, createdAt',
      })
      .upgrade(async (transaction) => {
        const invoiceTable = transaction.table('salesInvoices')
        const customerTable = transaction.table('customers')
        const invoices = (await invoiceTable.toArray()) as SalesInvoice[]

        for (const invoice of invoices) {
          if (invoice.customerId) continue

          const name = invoice.customerName?.trim() ?? ''
          const phone = invoice.customerPhone?.trim() ?? ''

          if (!name && !phone) continue

          const normalizedPhone = normalizeCustomerPhone(phone)
          const normalizedName = normalizeCustomerName(
            name || `Customer ${phone}`,
          )
          const existingCustomer = normalizedPhone
            ? await customerTable
                .where('normalizedPhone')
                .equals(normalizedPhone)
                .first()
            : await customerTable
                .where('normalizedName')
                .equals(normalizedName)
                .first()

          if (existingCustomer) {
            await invoiceTable.update(invoice.id, {
              customerId: existingCustomer.id,
            })
            continue
          }

          const createdAt = invoice.createdAt
          const customer: Customer = {
            id: crypto.randomUUID(),
            name: name || `Customer ${phone}`,
            normalizedName,
            phone: phone || undefined,
            normalizedPhone,
            createdAt,
            updatedAt: createdAt,
          }

          await customerTable.add(customer)
          await invoiceTable.update(invoice.id, { customerId: customer.id })
        }
      })

    this.version(9).stores({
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
      salesInvoices:
        'id, &receiptCode, status, customerId, createdAt, customerPhone',
      salesLines: 'id, invoiceId, productId',
      salePayments: 'id, invoiceId, method, createdAt',
      saleReturns: 'id, saleId, createdAt',
      saleReturnLines: 'id, returnId, saleLineId, productId',
      saleRefunds: 'id, saleId, returnId, createdAt',
      customers: 'id, name, normalizedName, phone, &normalizedPhone, createdAt',
      operatingExpenses: 'id, expenseDate, category, paymentMethod, createdAt',
    })

    this.version(10)
      .stores({
        categories: 'id, nameEn, parentId, isActive',
        brands: 'id, name, isActive',
        productTypes: 'id, name, categoryId, isActive',
        products:
          'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
        stockMovements:
          'id, productId, movementType, occurredAt, referenceType, referenceId',
        purchases:
          'id, status, supplierId, purchaseDate, supplierName, supplierInvoiceNumber',
        purchaseLines: 'id, purchaseId, productId',
        purchaseExpenses: 'id, purchaseId, allocationMethod',
        expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
        inventoryValuations: 'productId, status, updatedAt',
        pricingPolicies: 'productId, targetKind, updatedAt',
        salesInvoices:
          'id, &receiptCode, status, customerId, createdAt, customerPhone',
        salesLines: 'id, invoiceId, productId',
        salePayments: 'id, invoiceId, method, createdAt',
        saleReturns: 'id, saleId, createdAt',
        saleReturnLines: 'id, returnId, saleLineId, productId',
        saleRefunds: 'id, saleId, returnId, createdAt',
        customers: 'id, name, normalizedName, phone, &normalizedPhone, createdAt',
        operatingExpenses: 'id, expenseDate, category, paymentMethod, createdAt',
        suppliers: 'id, name, &normalizedName, phone, createdAt',
        supplierPayments: 'id, supplierId, purchaseId, method, createdAt',
      })
      .upgrade(async (transaction) => {
        const purchaseTable = transaction.table('purchases')
        const supplierTable = transaction.table('suppliers')
        const purchases = (await purchaseTable.toArray()) as Purchase[]
        const suppliersByName = new Map<string, Supplier>()

        for (const purchase of purchases) {
          const normalizedName = normalizeSupplierName(purchase.supplierName)
          if (!normalizedName) continue

          let supplier = suppliersByName.get(normalizedName)
          if (!supplier) {
            supplier = await supplierTable
              .where('normalizedName')
              .equals(normalizedName)
              .first() as Supplier | undefined
          }

          if (!supplier) {
            const timestamp = purchase.createdAt
            supplier = {
              id: crypto.randomUUID(),
              name: purchase.supplierName.trim().normalize('NFKC').replace(/\s+/g, ' '),
              normalizedName,
              createdAt: timestamp,
              updatedAt: timestamp,
            }
            await supplierTable.add(supplier)
          }

          suppliersByName.set(normalizedName, supplier)
          if (purchase.supplierId !== supplier.id) {
            await purchaseTable.update(purchase.id, { supplierId: supplier.id })
          }
        }
      })

    this.version(11).stores({
      categories: 'id, nameEn, parentId, isActive',
      brands: 'id, name, isActive',
      productTypes: 'id, name, categoryId, isActive',
      products:
        'id, shopNameEn, shopNameGu, originalName, sku, categoryId, brandId, productTypeId, isArchived',
      stockMovements:
        'id, productId, movementType, occurredAt, referenceType, referenceId',
      purchases:
        'id, status, supplierId, purchaseDate, supplierName, supplierInvoiceNumber',
      purchaseLines: 'id, purchaseId, productId',
      purchaseExpenses: 'id, purchaseId, allocationMethod',
      expenseAllocations: 'id, purchaseExpenseId, purchaseLineId',
      inventoryValuations: 'productId, status, updatedAt',
      pricingPolicies: 'productId, targetKind, updatedAt',
      salesInvoices:
        'id, &receiptCode, status, customerId, createdAt, customerPhone',
      salesLines: 'id, invoiceId, productId',
      salePayments: 'id, invoiceId, method, createdAt',
      saleReturns: 'id, saleId, createdAt',
      saleReturnLines: 'id, returnId, saleLineId, productId',
      saleRefunds: 'id, saleId, returnId, createdAt',
      customers: 'id, name, normalizedName, phone, &normalizedPhone, createdAt',
      operatingExpenses: 'id, expenseDate, category, paymentMethod, createdAt',
      suppliers: 'id, name, &normalizedName, phone, createdAt',
      supplierPayments: 'id, supplierId, purchaseId, method, createdAt',
      purchaseReturns: 'id, purchaseId, supplierId, createdAt',
      purchaseReturnLines: 'id, returnId, purchaseLineId, productId',
      supplierCredits: 'id, supplierId, purchaseId, returnId, createdAt',
    })
  }
}

export const db = new UmiyaDatabase()