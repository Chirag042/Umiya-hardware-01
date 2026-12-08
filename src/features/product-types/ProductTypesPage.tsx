import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { db } from '../../lib/localDb'
import type { Category, ProductType } from '../../types/catalog'

function normalizeName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function ProductTypesPage() {
  const [productTypes, setProductTypes] = useState<ProductType[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')

  const loadData = useCallback(async () => {
    try {
      const [typeRecords, categoryRecords] = await Promise.all([
        db.productTypes.orderBy('name').toArray(),
        db.categories.orderBy('nameEn').toArray(),
      ])
      setProductTypes(typeRecords)
      setCategories(categoryRecords)
      setError('')
    } catch (loadError) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  function resetForm() {
    setEditingId(null)
    setName('')
    setCategoryId('')
    setError('')
  }

  function editType(type: ProductType) {
    setEditingId(type.id)
    setName(type.name)
    setCategoryId(type.categoryId ?? '')
    setError('')
  }

  async function saveType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const cleanName = name.trim().replace(/\s+/g, ' ')
    const selectedCategoryId = categoryId || undefined

    if (!cleanName) {
      setError('Enter a product type name.')
      return
    }

    setIsSaving(true)
    setError('')

    try {
      await db.transaction(
        'rw',
        db.productTypes,
        db.categories,
        async () => {
          const records = await db.productTypes.toArray()
          const current = editingId
            ? records.find((type) => type.id === editingId)
            : undefined

          if (editingId && !current) {
            throw new Error('Product type not found. Refresh and try again.')
          }

          if (selectedCategoryId) {
            const category = await db.categories.get(selectedCategoryId)
            if (!category?.isActive) {
              throw new Error('Choose an active category.')
            }
          }

          const duplicate = records.some(
            (type) =>
              type.id !== editingId &&
              type.categoryId === selectedCategoryId &&
              normalizeName(type.name) === normalizeName(cleanName),
          )

          if (duplicate) {
            throw new Error('This product type already exists in that category.')
          }

          const now = new Date().toISOString()
          const record: ProductType = {
            id: current?.id ?? crypto.randomUUID(),
            name: cleanName,
            categoryId: selectedCategoryId,
            isActive: current?.isActive ?? true,
            createdAt: current?.createdAt ?? now,
            updatedAt: now,
          }

          await db.productTypes.put(record)
        },
      )

      resetForm()
      await loadData()
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  async function toggleType(type: ProductType) {
    setError('')

    try {
      await db.transaction('rw', db.productTypes, async () => {
        const current = await db.productTypes.get(type.id)
        if (!current) {
          throw new Error('Product type not found. Refresh and try again.')
        }

        const nextIsActive = !current.isActive

        if (nextIsActive) {
          const records = await db.productTypes.toArray()
          const duplicateActive = records.some(
            (item) =>
              item.id !== current.id &&
              item.isActive &&
              item.categoryId === current.categoryId &&
              normalizeName(item.name) === normalizeName(current.name),
          )

          if (duplicateActive) {
            throw new Error('Another active product type already has this name in that category.')
          }
        }

        await db.productTypes.update(current.id, {
          isActive: nextIsActive,
          updatedAt: new Date().toISOString(),
        })
      })

      await loadData()
    } catch (toggleError) {
      setError(getErrorMessage(toggleError))
    }
  }

  function getCategoryName(id?: string): string {
    if (!id) return 'All categories'
    return categories.find((category) => category.id === id)?.nameEn ?? 'Unavailable category'
  }

  const filteredTypes = productTypes.filter((type) =>
    normalizeName(`${type.name} ${getCategoryName(type.categoryId)}`)
      .includes(normalizeName(search)),
  )

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h2>Product Types</h2>
          <p className="catalog-description">
            Classify products within a category or make a type available to all categories.
          </p>
        </div>
        <span className="category-count">
          {productTypes.filter((type) => type.isActive).length} active
        </span>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <form className="category-form" onSubmit={saveType}>
        <h3>{editingId ? 'Edit product type' : 'Add a product type'}</h3>

        <div className="type-fields">
          <label className="brand-label">
            Type name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="For example, PVC Elbow"
              disabled={isSaving}
            />
          </label>

          <label className="brand-label">
            Category
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              disabled={isSaving}
            >
              <option value="">All categories</option>
              {categories
                .filter((category) => category.isActive)
                .map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.nameEn}
                  </option>
                ))}
            </select>
          </label>
        </div>

        <div className="category-buttons">
          <button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : editingId ? 'Save changes' : 'Add type'}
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
          <h3>Saved product types</h3>
          <input
            aria-label="Search product types"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search types or categories"
          />
        </div>

        {isLoading ? (
          <p className="category-empty">Loading product types...</p>
        ) : filteredTypes.length === 0 ? (
          <p className="category-empty">No matching product types.</p>
        ) : (
          filteredTypes.map((type) => (
            <article className="category-row" key={type.id}>
              <div>
                <strong>{type.name}</strong>
                <p className="type-category">{getCategoryName(type.categoryId)}</p>
                <span className={type.isActive ? 'active-label' : 'inactive-label'}>
                  {type.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="category-row-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => editType(type)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void toggleType(type)}
                >
                  {type.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default ProductTypesPage