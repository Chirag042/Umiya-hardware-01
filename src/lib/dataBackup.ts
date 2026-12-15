import { db } from './localDb'

export const BACKUP_FORMAT = 'umiya-hardware-local-backup'
export const BACKUP_FORMAT_VERSION = 1

const tableNames = [
  'categories',
  'brands',
  'productTypes',
  'products',
  'stockMovements',
  'purchases',
  'purchaseLines',
  'purchaseExpenses',
  'expenseAllocations',
  'inventoryValuations',
  'pricingPolicies',
  'salesInvoices',
  'salesLines',
  'salePayments',
  'saleReturns',
  'saleReturnLines',
  'saleRefunds',
  'customers',
  'operatingExpenses',
  'suppliers',
  'supplierPayments',
  'purchaseReturns',
  'purchaseReturnLines',
  'supplierCredits',
] as const

export type BackupTableName = (typeof tableNames)[number]

export type BackupData = Record<BackupTableName, unknown[]>

export interface DatabaseBackup {
  format: typeof BACKUP_FORMAT
  formatVersion: typeof BACKUP_FORMAT_VERSION
  schemaVersion: number
  exportedAt: string
  data: BackupData
}

export interface DatabaseBackupValidation {
  backup: DatabaseBackup
  recordCounts: Record<BackupTableName, number>
  totalRecords: number
}

const requiredFields: Record<BackupTableName, string[]> = {
  categories: ['id', 'nameEn', 'nameGu', 'isActive', 'createdAt', 'updatedAt'],
  brands: ['id', 'name', 'isActive', 'createdAt', 'updatedAt'],
  productTypes: ['id', 'name', 'isActive', 'createdAt', 'updatedAt'],
  products: [
    'id',
    'originalName',
    'shopNameEn',
    'shopNameGu',
    'sku',
    'categoryId',
    'stockUnit',
    'purchaseUnit',
    'purchaseToStockFactor',
    'minimumStockQuantity',
    'isArchived',
    'createdAt',
    'updatedAt',
  ],
  stockMovements: [
    'id',
    'productId',
    'movementType',
    'quantityDelta',
    'unit',
    'occurredAt',
    'createdAt',
  ],
  purchases: [
    'id',
    'supplierName',
    'purchaseDate',
    'status',
    'currency',
    'createdAt',
    'updatedAt',
  ],
  purchaseLines: [
    'id',
    'purchaseId',
    'productId',
    'productNameSnapshot',
    'quantityPurchaseUnit',
    'purchaseUnitSnapshot',
    'stockUnitSnapshot',
    'purchaseToStockFactorSnapshot',
    'quantityStockUnit',
    'unitPriceExcludingTax',
    'lineValueExcludingTax',
    'purchaseTaxAmount',
    'recoverableTaxAmount',
    'allocatedExpenseAmount',
    'landedCostTotal',
    'landedCostPerStockUnit',
  ],
  purchaseExpenses: [
    'id',
    'purchaseId',
    'description',
    'amount',
    'allocationMethod',
  ],
  expenseAllocations: [
    'id',
    'purchaseExpenseId',
    'purchaseLineId',
    'basisValue',
    'allocatedAmount',
  ],
  inventoryValuations: ['productId', 'inventoryValue', 'status', 'updatedAt'],
  pricingPolicies: ['productId', 'targetKind', 'targetValue', 'updatedAt'],
  salesInvoices: [
    'id',
    'receiptCode',
    'invoiceMode',
    'status',
    'subtotalBeforeDiscounts',
    'lineDiscountTotal',
    'subtotalAfterLineDiscounts',
    'invoiceDiscountTotal',
    'totalPayable',
    'amountPaid',
    'balanceDue',
    'totalCostOfGoods',
    'grossProfit',
    'createdAt',
  ],
  salesLines: [
    'id',
    'invoiceId',
    'productId',
    'productNameSnapshot',
    'skuSnapshot',
    'quantity',
    'unitSnapshot',
    'unitPrice',
    'grossAmount',
    'lineDiscount',
    'invoiceDiscountShare',
    'netAmount',
    'unitCostSnapshot',
    'costOfGoods',
    'grossProfit',
  ],
  salePayments: ['id', 'invoiceId', 'amount', 'method', 'createdAt'],
  saleReturns: [
    'id',
    'saleId',
    'reason',
    'returnAmount',
    'refundAmount',
    'createdAt',
  ],
  saleReturnLines: [
    'id',
    'returnId',
    'saleLineId',
    'productId',
    'productNameSnapshot',
    'skuSnapshot',
    'quantity',
    'unitSnapshot',
    'returnAmount',
    'costReturned',
  ],
  saleRefunds: [
    'id',
    'saleId',
    'returnId',
    'amount',
    'method',
    'createdAt',
  ],
  customers: [
    'id',
    'name',
    'normalizedName',
    'createdAt',
    'updatedAt',
  ],
  operatingExpenses: [
    'id',
    'expenseDate',
    'category',
    'description',
    'amount',
    'paymentMethod',
    'createdAt',
  ],
  suppliers: [
    'id',
    'name',
    'normalizedName',
    'createdAt',
    'updatedAt',
  ],
  supplierPayments: [
    'id',
    'supplierId',
    'purchaseId',
    'amount',
    'method',
    'createdAt',
  ],
  purchaseReturns: [
    'id',
    'purchaseId',
    'supplierId',
    'reason',
    'creditAmount',
    'costRemoved',
    'createdAt',
  ],
  purchaseReturnLines: [
    'id',
    'returnId',
    'purchaseLineId',
    'productId',
    'productNameSnapshot',
    'skuSnapshot',
    'quantity',
    'unitSnapshot',
    'creditAmount',
    'costRemoved',
  ],
  supplierCredits: [
    'id',
    'supplierId',
    'purchaseId',
    'returnId',
    'amount',
    'createdAt',
  ],
}

const booleanFields: Partial<Record<BackupTableName, string[]>> = {
  categories: ['isActive'],
  brands: ['isActive'],
  productTypes: ['isActive'],
  products: ['isArchived'],
}

const enumFields: Partial<
  Record<BackupTableName, Record<string, string[]>>
> = {
  stockMovements: {
    movementType: [
      'opening',
      'adjustment',
      'purchase',
      'sale',
      'sale_return',
      'purchase_return',
      'damage',
    ],
  },
  purchases: {
    status: ['draft', 'posted'],
    currency: ['INR'],
  },
  purchaseExpenses: {
    allocationMethod: [
      'purchase_value',
      'quantity',
      'weight',
      'volume',
      'equal',
      'manual',
    ],
  },
  inventoryValuations: {
    status: ['valued', 'unvalued'],
  },
  pricingPolicies: {
    targetKind: ['gross_margin', 'fixed_profit'],
  },
  salesInvoices: {
    invoiceMode: ['non_gst_receipt'],
    status: ['completed', 'partially_returned', 'returned', 'voided'],
  },
  salePayments: {
    method: ['cash', 'upi', 'card', 'bank_transfer', 'other'],
  },
  saleRefunds: {
    method: ['cash', 'upi', 'card', 'bank_transfer', 'other'],
  },
  operatingExpenses: {
    category: [
      'rent',
      'utilities',
      'wages',
      'transport',
      'maintenance',
      'office_supplies',
      'marketing',
      'bank_charges',
      'other',
    ],
    paymentMethod: ['cash', 'upi', 'card', 'bank_transfer', 'other'],
  },
  supplierPayments: {
    method: ['cash', 'upi', 'card', 'bank_transfer', 'other'],
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertBackupStoreRegistry(): void {
  const expected = [...tableNames].sort()
  const actual = db.tables.map((table) => table.name).sort()
  if (
    expected.length !== actual.length ||
    expected.some((name, index) => name !== actual[index])
  ) {
    throw new Error(
      'Backup store registry does not match the current database schema.',
    )
  }
}

function readTableRows(
  data: Record<string, unknown>,
  tableName: BackupTableName,
): Record<string, unknown>[] {
  const rows = data[tableName]
  if (!Array.isArray(rows)) {
    throw new Error(`Backup store "${tableName}" is missing or invalid.`)
  }

  const table = db.table(tableName)
  const primaryKeyPath = table.schema.primKey.keyPath
  if (typeof primaryKeyPath !== 'string') {
    throw new Error(`Database store "${tableName}" has an unsupported key schema.`)
  }

  const primaryKeys = new Set<string>()
  const uniqueIndexKeys = new Map<string, Set<string>>()
  for (const index of table.schema.indexes.filter((item) => item.unique)) {
    if (typeof index.keyPath === 'string') {
      uniqueIndexKeys.set(index.name, new Set<string>())
    }
  }

  const checkedRows: Record<string, unknown>[] = []
  for (const [index, rawRow] of rows.entries()) {
    if (!isRecord(rawRow)) {
      throw new Error(`Backup store "${tableName}" row ${index + 1} is invalid.`)
    }

    for (const field of requiredFields[tableName]) {
      if (!(field in rawRow) || rawRow[field] === null) {
        throw new Error(
          `Backup store "${tableName}" row ${index + 1} is missing "${field}".`,
        )
      }
      const fieldValue = rawRow[field]
      const expectedBoolean = booleanFields[tableName]?.includes(field)
      if (
        (expectedBoolean && typeof fieldValue !== 'boolean') ||
        (!expectedBoolean && typeof fieldValue !== 'string')
      ) {
        throw new Error(
          `Backup store "${tableName}" row ${index + 1} has an invalid "${field}".`,
        )
      }
    }
    if (tableName === 'products') {
      for (const field of [
        'weightPerPurchaseUnitKg',
        'volumePerPurchaseUnitL',
      ]) {
        if (!(field in rawRow)) continue
        const value = rawRow[field]
        if (
          typeof value !== 'string' ||
          !/^\d+(?:\.\d{1,6})?$/.test(value) ||
          !Number.isFinite(Number(value)) ||
          Number(value) <= 0
        ) {
          throw new Error(
            `Backup store "products" row ${index + 1} has an invalid "${field}".`,
          )
        }
      }
    }
    for (const [field, values] of Object.entries(enumFields[tableName] ?? {})) {
      if (
        typeof rawRow[field] !== 'string' ||
        !values.includes(rawRow[field])
      ) {
        throw new Error(
          `Backup store "${tableName}" row ${index + 1} has an unsupported "${field}" value.`,
        )
      }
    }

    const key = rawRow[primaryKeyPath]
    if (typeof key !== 'string' || !key.trim()) {
      throw new Error(
        `Backup store "${tableName}" row ${index + 1} has an invalid primary key.`,
      )
    }
    if (primaryKeys.has(key)) {
      throw new Error(`Backup store "${tableName}" contains duplicate keys.`)
    }
    primaryKeys.add(key)

    for (const index of table.schema.indexes.filter((item) => item.unique)) {
      if (typeof index.keyPath !== 'string') continue
      const indexValue = rawRow[index.keyPath]
      if (typeof indexValue !== 'string') continue
      const seen = uniqueIndexKeys.get(index.name)
      if (!seen) continue
      if (seen.has(indexValue)) {
        throw new Error(
          `Backup store "${tableName}" contains duplicate "${index.keyPath}" values.`,
        )
      }
      seen.add(indexValue)
    }

    checkedRows.push(rawRow)
  }

  return checkedRows
}

function validateRelations(data: BackupData): void {
  const ids = (name: BackupTableName, key = 'id') =>
    new Set(
      data[name].map((row) => {
        if (!isRecord(row)) return ''
        return typeof row[key] === 'string' ? row[key] as string : ''
      }),
    )
  const purchases = ids('purchases')
  const purchaseExpenses = ids('purchaseExpenses')
  const purchaseLines = ids('purchaseLines')
  const invoices = ids('salesInvoices')
  const salesLines = ids('salesLines')
  const returns = ids('saleReturns')
  const suppliers = ids('suppliers')
  const purchaseReturns = ids('purchaseReturns')

  const requireReference = (
    rows: unknown[],
    field: string,
    known: Set<string>,
    storeName: BackupTableName,
  ) => {
    for (const row of rows) {
      if (!isRecord(row)) continue
      const reference = row[field]
      if (typeof reference !== 'string' || !known.has(reference)) {
        throw new Error(`Backup ${storeName} contains a missing ${field} reference.`)
      }
    }
  }

  requireReference(data.purchaseLines, 'purchaseId', purchases, 'purchaseLines')
  requireReference(data.purchaseExpenses, 'purchaseId', purchases, 'purchaseExpenses')
  requireReference(
    data.expenseAllocations,
    'purchaseExpenseId',
    purchaseExpenses,
    'expenseAllocations',
  )
  requireReference(
    data.expenseAllocations,
    'purchaseLineId',
    purchaseLines,
    'expenseAllocations',
  )
  requireReference(data.salesLines, 'invoiceId', invoices, 'salesLines')
  requireReference(data.salePayments, 'invoiceId', invoices, 'salePayments')
  requireReference(data.saleReturns, 'saleId', invoices, 'saleReturns')
  requireReference(data.saleReturnLines, 'returnId', returns, 'saleReturnLines')
  requireReference(data.saleReturnLines, 'saleLineId', salesLines, 'saleReturnLines')
  requireReference(data.saleRefunds, 'saleId', invoices, 'saleRefunds')
  requireReference(data.saleRefunds, 'returnId', returns, 'saleRefunds')
  requireReference(data.supplierPayments, 'supplierId', suppliers, 'supplierPayments')
  requireReference(data.supplierPayments, 'purchaseId', purchases, 'supplierPayments')
  requireReference(data.purchaseReturns, 'purchaseId', purchases, 'purchaseReturns')
  requireReference(data.purchaseReturns, 'supplierId', suppliers, 'purchaseReturns')
  requireReference(
    data.purchaseReturnLines,
    'returnId',
    purchaseReturns,
    'purchaseReturnLines',
  )
  requireReference(
    data.purchaseReturnLines,
    'purchaseLineId',
    purchaseLines,
    'purchaseReturnLines',
  )
  requireReference(data.supplierCredits, 'supplierId', suppliers, 'supplierCredits')
  requireReference(data.supplierCredits, 'purchaseId', purchases, 'supplierCredits')
  requireReference(
    data.supplierCredits,
    'returnId',
    purchaseReturns,
    'supplierCredits',
  )
}

export function validateDatabaseBackup(
  value: unknown,
): DatabaseBackupValidation {
  assertBackupStoreRegistry()
  if (!isRecord(value) || value.format !== BACKUP_FORMAT) {
    throw new Error('This file is not a Umiya Hardware backup.')
  }
  if (value.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new Error('This backup format version is not supported.')
  }
  if (value.schemaVersion !== db.verno) {
    throw new Error(
      `This backup uses database version ${String(value.schemaVersion)}; the current app requires version ${db.verno}.`,
    )
  }
  if (
    typeof value.exportedAt !== 'string' ||
    Number.isNaN(new Date(value.exportedAt).getTime())
  ) {
    throw new Error('Backup export timestamp is invalid.')
  }
  if (!isRecord(value.data)) {
    throw new Error('Backup data section is missing or invalid.')
  }

  const expectedNames = [...tableNames].sort()
  const actualNames = Object.keys(value.data).sort()
  if (
    expectedNames.length !== actualNames.length ||
    expectedNames.some((name, index) => name !== actualNames[index])
  ) {
    throw new Error('Backup stores do not match the current database schema.')
  }

  const data = Object.fromEntries(
    tableNames.map((name) => [name, readTableRows(value.data as Record<string, unknown>, name)]),
  ) as BackupData
  validateRelations(data)

  const recordCounts = Object.fromEntries(
    tableNames.map((name) => [name, data[name].length]),
  ) as Record<BackupTableName, number>

  return {
    backup: {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: db.verno,
      exportedAt: value.exportedAt,
      data,
    },
    recordCounts,
    totalRecords: Object.values(recordCounts).reduce(
      (total, count) => total + count,
      0,
    ),
  }
}

export async function createDatabaseBackup(): Promise<DatabaseBackup> {
  assertBackupStoreRegistry()
  const tables = tableNames.map((name) => db.table(name))
  const entries = await db.transaction('r', tables, async () => {
    const records: Array<readonly [BackupTableName, unknown[]]> = []
    for (const name of tableNames) {
      records.push([name, await db.table(name).toArray()])
    }
    return records
  })
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: db.verno,
    exportedAt: new Date().toISOString(),
    data: Object.fromEntries(entries) as BackupData,
  }
}

export async function restoreDatabaseBackup(
  value: unknown,
): Promise<DatabaseBackupValidation> {
  const validation = validateDatabaseBackup(value)
  const tables = tableNames.map((name) => db.table(name))

  await db.transaction('rw', tables, async () => {
    for (const table of tables) await table.clear()
    for (const name of tableNames) {
      const rows = validation.backup.data[name]
      if (rows.length > 0) await db.table(name).bulkAdd(rows)
    }
  })

  return validation
}
