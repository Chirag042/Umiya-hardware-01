import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  createDatabaseBackup,
  restoreDatabaseBackup,
  validateDatabaseBackup,
} from './dataBackup'

describe('local database backups', () => {
  beforeEach(async () => {
    await db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) await table.clear()
    })
  })

  it('exports a consistent versioned snapshot and restores it atomically', async () => {
    await db.categories.add({
      id: 'category-original',
      nameEn: 'Hardware',
      nameGu: '',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const backup = await createDatabaseBackup()
    expect(backup).toMatchObject({
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: db.verno,
    })
    expect(backup.data.categories).toHaveLength(1)
    expect(Object.keys(backup.data)).toHaveLength(db.tables.length)

    await db.categories.add({
      id: 'category-extra',
      nameEn: 'Temporary',
      nameGu: '',
      isActive: true,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })
    const restored = await restoreDatabaseBackup(
      JSON.parse(JSON.stringify(backup)) as unknown,
    )

    expect(restored.totalRecords).toBe(1)
    expect(await db.categories.toArray()).toEqual([backup.data.categories[0]])
  })

  it('rejects invalid rows and missing relationships without changing current records', async () => {
    await db.categories.add({
      id: 'keep-this',
      nameEn: 'Keep',
      nameGu: '',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const backup = await createDatabaseBackup()
    const invalidRow = structuredClone(backup)
    invalidRow.data.categories[0] = { id: 'bad', isActive: 'yes' }

    expect(() => validateDatabaseBackup(invalidRow)).toThrow(
      'Backup store "categories" row 1 is missing "nameEn".',
    )
    expect(await db.categories.get('keep-this')).toBeDefined()

    const invalidEnum = structuredClone(backup)
    invalidEnum.data.inventoryValuations = [
      {
        productId: 'product-a',
        inventoryValue: '0.00',
        status: 'invalid',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]
    expect(() => validateDatabaseBackup(invalidEnum)).toThrow(
      'Backup store "inventoryValuations" row 1 has an unsupported "status" value.',
    )

    const invalidMeasurement = structuredClone(backup)
    invalidMeasurement.data.products = [
      {
        id: 'product-a',
        originalName: 'Product',
        shopNameEn: 'Product',
        shopNameGu: '',
        sku: '',
        categoryId: 'category-a',
        stockUnit: 'Piece',
        purchaseUnit: 'Box',
        purchaseToStockFactor: '1',
        minimumStockQuantity: '0',
        weightPerPurchaseUnitKg: '0',
        isArchived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]
    expect(() => validateDatabaseBackup(invalidMeasurement)).toThrow(
      'Backup store "products" row 1 has an invalid "weightPerPurchaseUnitKg".',
    )

    const invalidRelation = structuredClone(backup)
    invalidRelation.data.salesLines = [
      {
        id: 'orphan-line',
        invoiceId: 'missing-invoice',
        productId: 'product-a',
        productNameSnapshot: 'Product',
        skuSnapshot: '',
        quantity: '1',
        unitSnapshot: 'Piece',
        unitPrice: '1.00',
        grossAmount: '1.00',
        lineDiscount: '0.00',
        invoiceDiscountShare: '0.00',
        netAmount: '1.00',
        unitCostSnapshot: '1.000000',
        costOfGoods: '1.00',
        grossProfit: '0.00',
      },
    ]
    await expect(restoreDatabaseBackup(invalidRelation)).rejects.toThrow(
      'Backup salesLines contains a missing invoiceId reference.',
    )
    expect(await db.categories.get('keep-this')).toBeDefined()
  })

  it('rejects incompatible versions and unknown or missing stores', async () => {
    const backup = await createDatabaseBackup()
    expect(() =>
      validateDatabaseBackup({ ...backup, schemaVersion: backup.schemaVersion + 1 }),
    ).toThrow('This backup uses database version')

    const missingStore = { ...backup, data: { ...backup.data } }
    delete (missingStore.data as Partial<typeof backup.data>).suppliers
    expect(() => validateDatabaseBackup(missingStore)).toThrow(
      'Backup stores do not match the current database schema.',
    )
  })
})
