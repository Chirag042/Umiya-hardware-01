import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { db } from '../../lib/localDb'
import type { Brand } from '../../types/catalog'

function normalizeName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function BrandsPage() {
  const [brands, setBrands] = useState<Brand[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')

  const loadBrands = useCallback(async () => {
    try {
      const records = await db.brands.orderBy('name').toArray()
      setBrands(records)
      setError('')
    } catch (loadError) {
      setError(getErrorMessage(loadError))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBrands()
  }, [loadBrands])

  function resetForm() {
    setEditingId(null)
    setName('')
    setError('')
  }

  function editBrand(brand: Brand) {
    setEditingId(brand.id)
    setName(brand.name)
    setError('')
  }

  async function saveBrand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const cleanName = name.trim().replace(/\s+/g, ' ')
    if (!cleanName) {
      setError('Enter a brand name.')
      return
    }

    setIsSaving(true)
    setError('')

    try {
      await db.transaction('rw', db.brands, async () => {
        const records = await db.brands.toArray()
        const current = editingId
          ? records.find((brand) => brand.id === editingId)
          : undefined

        if (editingId && !current) {
          throw new Error('Brand not found. Refresh and try again.')
        }

        const duplicate = records.some(
          (brand) =>
            brand.id !== editingId &&
            normalizeName(brand.name) === normalizeName(cleanName),
        )

        if (duplicate) {
          throw new Error('A brand with this name already exists.')
        }

        const now = new Date().toISOString()
        const record: Brand = {
          id: current?.id ?? crypto.randomUUID(),
          name: cleanName,
          isActive: current?.isActive ?? true,
          createdAt: current?.createdAt ?? now,
          updatedAt: now,
        }

        await db.brands.put(record)
      })

      resetForm()
      await loadBrands()
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setIsSaving(false)
    }
  }

  async function toggleBrand(brand: Brand) {
    setError('')

    try {
      await db.transaction('rw', db.brands, async () => {
        const current = await db.brands.get(brand.id)
        if (!current) {
          throw new Error('Brand not found. Refresh and try again.')
        }

        const nextIsActive = !current.isActive

        if (nextIsActive) {
          const records = await db.brands.toArray()
          const duplicateActive = records.some(
            (item) =>
              item.id !== current.id &&
              item.isActive &&
              normalizeName(item.name) === normalizeName(current.name),
          )

          if (duplicateActive) {
            throw new Error('Another active brand already has this name.')
          }
        }

        await db.brands.update(current.id, {
          isActive: nextIsActive,
          updatedAt: new Date().toISOString(),
        })
      })

      await loadBrands()
    } catch (toggleError) {
      setError(getErrorMessage(toggleError))
    }
  }

  const filteredBrands = brands.filter((brand) =>
    normalizeName(brand.name).includes(normalizeName(search)),
  )

  return (
    <section className="catalog-section">
      <div className="catalog-heading">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h2>Brands</h2>
          <p className="catalog-description">
            Manage the brands assigned to your products.
          </p>
        </div>
        <span className="category-count">
          {brands.filter((brand) => brand.isActive).length} active
        </span>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <form className="category-form" onSubmit={saveBrand}>
        <h3>{editingId ? 'Edit brand' : 'Add a brand'}</h3>
        <label className="brand-label">
          Brand name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder="For example, Havells"
            disabled={isSaving}
          />
        </label>
        <div className="category-buttons">
          <button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : editingId ? 'Save changes' : 'Add brand'}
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
          <h3>Saved brands</h3>
          <input
            aria-label="Search brands"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search brands"
          />
        </div>

        {isLoading ? (
          <p className="category-empty">Loading brands...</p>
        ) : filteredBrands.length === 0 ? (
          <p className="category-empty">No matching brands.</p>
        ) : (
          filteredBrands.map((brand) => (
            <article className="category-row" key={brand.id}>
              <div>
                <strong>{brand.name}</strong>
                <span className={brand.isActive ? 'active-label' : 'inactive-label'}>
                  {brand.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="category-row-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => editBrand(brand)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void toggleBrand(brand)}
                >
                  {brand.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default BrandsPage