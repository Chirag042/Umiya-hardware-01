import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { db } from '../../lib/localDb'
import type { Brand, Category, Product, ProductType } from '../../types/catalog'

interface ProductDraft {
  originalName: string
  manufacturerName: string
  shopNameEn: string
  shopNameGu: string
  description: string
  sku: string
  categoryId: string
  brandId: string
  productTypeId: string
  stockUnit: string
  purchaseUnit: string
  purchaseToStockFactor: string
  minimumStockQuantity: string
  weightPerPurchaseUnitKg: string
  volumePerPurchaseUnitL: string
}

const emptyDraft: ProductDraft = {
  originalName: '',
  manufacturerName: '',
  shopNameEn: '',
  shopNameGu: '',
  description: '',
  sku: '',
  categoryId: '',
  brandId: '',
  productTypeId: '',
  stockUnit: 'Piece',
  purchaseUnit: 'Piece',
  purchaseToStockFactor: '1',
  minimumStockQuantity: '0',
  weightPerPurchaseUnitKg: '',
  volumePerPurchaseUnitL: '',
}

function normalize(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

function validDecimal(value: string, allowZero: boolean): boolean {
  if (!/^\d+(\.\d{1,6})?$/.test(value)) return false
  const parsed = Number(value)
  return Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0)
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [productTypes, setProductTypes] = useState<ProductType[]>([])
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')

  const loadData = useCallback(async () => {
    try {
      const [productRecords, categoryRecords, brandRecords, typeRecords] =
        await Promise.all([
          db.products.orderBy('shopNameEn').toArray(),
          db.categories.toArray(),
          db.brands.toArray(),
          db.productTypes.toArray(),
        ])

      setProducts(productRecords)
      setCategories(categoryRecords)
      setBrands(brandRecords)
      setProductTypes(typeRecords)
      setError('')
    } catch (loadError) {
      setError(message(loadError))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function updateDraft<K extends keyof ProductDraft>(field: K, value: ProductDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }))
    setError('')
  }

  function resetForm() {
    setDraft(emptyDraft)
    setEditingId(null)
    setError('')
  }

  function editProduct(product: Product) {
    setDraft({
      originalName: product.originalName,
      manufacturerName: product.manufacturerName ?? '',
      shopNameEn: product.shopNameEn,
      shopNameGu: product.shopNameGu,
      description: product.description ?? '',
      sku: product.sku,
      categoryId: product.categoryId,
      brandId: product.brandId ?? '',
      productTypeId: product.productTypeId ?? '',
      stockUnit: product.stockUnit,
      purchaseUnit: product.purchaseUnit,
      purchaseToStockFactor: product.purchaseToStockFactor,
      minimumStockQuantity: product.minimumStockQuantity,
      weightPerPurchaseUnitKg: product.weightPerPurchaseUnitKg ?? '',
      volumePerPurchaseUnitL: product.volumePerPurchaseUnitL ?? '',
    })
    setEditingId(product.id)
    setError('')
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const clean = {
      ...draft,
      originalName: draft.originalName.trim(),
      manufacturerName: draft.manufacturerName.trim(),
      shopNameEn: draft.shopNameEn.trim(),
      shopNameGu: draft.shopNameGu.trim(),
      description: draft.description.trim(),
      sku: draft.sku.trim(),
      stockUnit: draft.stockUnit.trim(),
      purchaseUnit: draft.purchaseUnit.trim(),
      purchaseToStockFactor: draft.purchaseToStockFactor.trim(),
      minimumStockQuantity: draft.minimumStockQuantity.trim(),
      weightPerPurchaseUnitKg: draft.weightPerPurchaseUnitKg.trim(),
      volumePerPurchaseUnitL: draft.volumePerPurchaseUnitL.trim(),
    }

    if (!clean.originalName || !clean.shopNameEn || !clean.categoryId) {
      setError('Original name, English shop name, and category are required.')
      return
    }

    if (!clean.stockUnit || !clean.purchaseUnit) {
      setError('Enter both the stock unit and purchase unit.')
      return
    }

    if (!validDecimal(clean.purchaseToStockFactor, false)) {
      setError('Conversion factor must be greater than zero, with up to 6 decimal places.')
      return
    }

    if (!validDecimal(clean.minimumStockQuantity, true)) {
      setError('Minimum stock must be zero or greater, with up to 6 decimal places.')
      return
    }

    if (
      clean.weightPerPurchaseUnitKg &&
      !validDecimal(clean.weightPerPurchaseUnitKg, false)
    ) {
      setError('Weight per purchase unit must be greater than zero, with up to 6 decimal places.')
      return
    }

    if (
      clean.volumePerPurchaseUnitL &&
      !validDecimal(clean.volumePerPurchaseUnitL, false)
    ) {
      setError('Volume per purchase unit must be greater than zero, with up to 6 decimal places.')
      return
    }

    setIsSaving(true)
    setError('')

    try {
      await db.transaction(
        'rw',
        db.products,
        db.categories,
        db.brands,
        db.productTypes,
        async () => {
          const [allProducts, category, brand, productType] = await Promise.all([
            db.products.toArray(),
            db.categories.get(clean.categoryId),
            clean.brandId ? db.brands.get(clean.brandId) : undefined,
            clean.productTypeId
              ? db.productTypes.get(clean.productTypeId)
              : undefined,
          ])

          const current = editingId
            ? allProducts.find((product) => product.id === editingId)
            : undefined

          if (editingId && !current) {
            throw new Error('Product not found. Refresh and try again.')
          }

          if (!category?.isActive) {
            throw new Error('Choose an active category.')
          }

          if (clean.brandId && !brand?.isActive) {
            throw new Error('Choose an active brand.')
          }

          if (clean.productTypeId) {
            if (!productType?.isActive) {
              throw new Error('Choose an active product type.')
            }
            if (productType.categoryId && productType.categoryId !== category.id) {
              throw new Error('The selected product type belongs to a different category.')
            }
          }

          if (
            clean.sku &&
            allProducts.some(
              (product) =>
                product.id !== editingId &&
                normalize(product.sku) === normalize(clean.sku),
            )
          ) {
            throw new Error('This SKU is already used by another product.')
          }

          const now = new Date().toISOString()
          const record: Product = {
            id: current?.id ?? crypto.randomUUID(),
            originalName: clean.originalName,
            manufacturerName: clean.manufacturerName || undefined,
            shopNameEn: clean.shopNameEn,
            shopNameGu: clean.shopNameGu,
            description: clean.description || undefined,
            sku: clean.sku,
            categoryId: category.id,
            brandId: brand?.id,
            productTypeId: productType?.id,
            stockUnit: clean.stockUnit,
            purchaseUnit: clean.purchaseUnit,
            purchaseToStockFactor: clean.purchaseToStockFactor,
            minimumStockQuantity: clean.minimumStockQuantity,
            weightPerPurchaseUnitKg:
              clean.weightPerPurchaseUnitKg || undefined,
            volumePerPurchaseUnitL:
              clean.volumePerPurchaseUnitL || undefined,
            isArchived: current?.isArchived ?? false,
            createdAt: current?.createdAt ?? now,
            updatedAt: now,
          }

          await db.products.put(record)
        },
      )

      resetForm()
      await loadData()
    } catch (saveError) {
      setError(message(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  async function archiveProduct(product: Product) {
    if (!window.confirm(`Archive "${product.shopNameEn}"?`)) return

    try {
      await db.products.update(product.id, {
        isArchived: true,
        updatedAt: new Date().toISOString(),
      })
      await loadData()
    } catch (archiveError) {
      setError(message(archiveError))
    }
  }

  const categoryName = (id: string) =>
    categories.find((category) => category.id === id)?.nameEn ?? 'Unknown category'

  const filteredProducts = products
    .filter((product) => !product.isArchived)
    .filter((product) => {
      const text = normalize(search)
      return normalize([
        product.originalName,
        product.manufacturerName ?? '',
        product.shopNameEn,
        product.shopNameGu,
        product.sku,
        categoryName(product.categoryId),
      ].join(' ')).includes(text)
    })

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h2>Products</h2>
          <p className="catalog-description">
            Product identity and unit setup only. Stock and prices come from transactions.
          </p>
        </div>
        <span className="category-count">{filteredProducts.length} active</span>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <form className="category-form" onSubmit={saveProduct}>
        <h3>{editingId ? 'Edit product' : 'Add a product'}</h3>

        <div className="product-fields">
          <label className="brand-label">
            Original product name *
            <input
              value={draft.originalName}
              onChange={(event) => updateDraft('originalName', event.target.value)}
              maxLength={200}
              required
            />
          </label>

          <label className="brand-label">
            Manufacturer / company
            <input
              value={draft.manufacturerName}
              onChange={(event) => updateDraft('manufacturerName', event.target.value)}
              maxLength={150}
            />
          </label>

          <label className="brand-label">
            Shop name in English *
            <input
              value={draft.shopNameEn}
              onChange={(event) => updateDraft('shopNameEn', event.target.value)}
              maxLength={200}
              required
            />
          </label>

          <label className="brand-label">
            Shop name in Gujarati
            <input
              lang="gu"
              value={draft.shopNameGu}
              onChange={(event) => updateDraft('shopNameGu', event.target.value)}
              maxLength={200}
            />
          </label>

          <label className="brand-label">
            SKU / product code
            <input
              value={draft.sku}
              onChange={(event) => updateDraft('sku', event.target.value)}
              maxLength={80}
            />
          </label>

          <label className="brand-label">
            Category *
            <select
              value={draft.categoryId}
              onChange={(event) => {
                setDraft((current) => ({
                  ...current,
                  categoryId: event.target.value,
                  productTypeId: '',
                }))
              }}
              required
            >
              <option value="">Select category</option>
              {categories.filter((item) => item.isActive).map((item) => (
                <option key={item.id} value={item.id}>{item.nameEn}</option>
              ))}
            </select>
          </label>

          <label className="brand-label">
            Brand
            <select
              value={draft.brandId}
              onChange={(event) => updateDraft('brandId', event.target.value)}
            >
              <option value="">No brand</option>
              {brands.filter((item) => item.isActive).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>

          <label className="brand-label">
            Product type
            <select
              value={draft.productTypeId}
              onChange={(event) => updateDraft('productTypeId', event.target.value)}
            >
              <option value="">No type</option>
              {productTypes
                .filter((item) => item.isActive &&
                  (!item.categoryId || item.categoryId === draft.categoryId))
                .map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
            </select>
          </label>

          <label className="brand-label">
            Stock / selling unit *
            <input
              value={draft.stockUnit}
              onChange={(event) => updateDraft('stockUnit', event.target.value)}
              placeholder="Piece, metre, kg..."
              maxLength={40}
              required
            />
          </label>

          <label className="brand-label">
            Purchase unit *
            <input
              value={draft.purchaseUnit}
              onChange={(event) => updateDraft('purchaseUnit', event.target.value)}
              placeholder="Piece, box, roll..."
              maxLength={40}
              required
            />
          </label>

          <label className="brand-label">
            Units per purchase unit *
            <input
              inputMode="decimal"
              value={draft.purchaseToStockFactor}
              onChange={(event) =>
                updateDraft('purchaseToStockFactor', event.target.value)
              }
              placeholder="Example: 100"
              required
            />
          </label>

          <label className="brand-label">
            Low-stock threshold ({draft.stockUnit})
            <input
              inputMode="decimal"
              value={draft.minimumStockQuantity}
              onChange={(event) =>
                updateDraft('minimumStockQuantity', event.target.value)
              }
              required
            />
          </label>

          <label className="brand-label">
            Weight per {draft.purchaseUnit || 'purchase unit'} (kg, optional)
            <input
              inputMode="decimal"
              value={draft.weightPerPurchaseUnitKg}
              onChange={(event) =>
                updateDraft('weightPerPurchaseUnitKg', event.target.value)
              }
              placeholder="Used for freight allocation"
            />
          </label>

          <label className="brand-label">
            Volume per {draft.purchaseUnit || 'purchase unit'} (L, optional)
            <input
              inputMode="decimal"
              value={draft.volumePerPurchaseUnitL}
              onChange={(event) =>
                updateDraft('volumePerPurchaseUnitL', event.target.value)
              }
              placeholder="Used for freight allocation"
            />
          </label>

          <label className="brand-label product-description">
            Description
            <textarea
              value={draft.description}
              onChange={(event) => updateDraft('description', event.target.value)}
              maxLength={1000}
              rows={3}
            />
          </label>
        </div>

        <div className="category-buttons">
          <button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : editingId ? 'Save changes' : 'Add product'}
          </button>
          {editingId && (
            <button type="button" className="secondary-button" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className="category-list">
        <div className="brand-list-heading">
          <h3>Active products</h3>
          <input
            aria-label="Search products"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search names, SKU, category"
          />
        </div>

        {isLoading ? (
          <p className="category-empty">Loading products...</p>
        ) : filteredProducts.length === 0 ? (
          <p className="category-empty">No matching products.</p>
        ) : (
          filteredProducts.map((product) => (
            <article className="category-row" key={product.id}>
              <div>
                <strong>{product.shopNameEn}</strong>
                {product.shopNameGu && <p lang="gu">{product.shopNameGu}</p>}
                <p className="type-category">
                  {product.sku || 'No SKU'} · {categoryName(product.categoryId)} ·{' '}
                  {product.stockUnit}
                </p>
              </div>

              <div className="category-row-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => editProduct(product)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void archiveProduct(product)}
                >
                  Archive
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default ProductsPage