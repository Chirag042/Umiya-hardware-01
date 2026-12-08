import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { db } from '../../lib/localDb'
import type { Category } from '../../types/catalog'

function normalizeName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [nameEn, setNameEn] = useState('')
  const [nameGu, setNameGu] = useState('')
  const [formError, setFormError] = useState('')
  const [pageError, setPageError] = useState('')

  const loadCategories = useCallback(async () => {
    setIsLoading(true)
    setPageError('')

    try {
      const records = await db.categories.orderBy('nameEn').toArray()
      setCategories(records)
    } catch (error) {
      setPageError(getErrorMessage(error))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCategories()
  }, [loadCategories])

  function resetForm() {
    setEditingId(null)
    setNameEn('')
    setNameGu('')
    setFormError('')
  }

  function startEditing(category: Category) {
    setEditingId(category.id)
    setNameEn(category.nameEn)
    setNameGu(category.nameGu)
    setFormError('')
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')

    const cleanNameEn = nameEn.trim().replace(/\s+/g, ' ')
    const cleanNameGu = nameGu.trim()

    if (!cleanNameEn) {
      setFormError('Enter the category name in English.')
      return
    }

    setIsSaving(true)

    try {
      await db.transaction('rw', db.categories, async () => {
        const records = await db.categories.toArray()
        const current = editingId
          ? records.find((category) => category.id === editingId)
          : undefined

        if (editingId && !current) {
          throw new Error('Category not found. Refresh and try again.')
        }

        const duplicate = records.some(
          (category) =>
            category.id !== editingId &&
            category.isActive &&
            normalizeName(category.nameEn) === normalizeName(cleanNameEn),
        )

        if (duplicate) {
          throw new Error('An active category with this English name already exists.')
        }

        const now = new Date().toISOString()

        const category: Category = {
          id: current?.id ?? crypto.randomUUID(),
          nameEn: cleanNameEn,
          nameGu: cleanNameGu,
          parentId: current?.parentId,
          isActive: current?.isActive ?? true,
          createdAt: current?.createdAt ?? now,
          updatedAt: now,
        }

        await db.categories.put(category)
      })

      resetForm()
      await loadCategories()
    } catch (error) {
      setFormError(getErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }

  async function toggleCategory(category: Category) {
    setPageError('')

    try {
      await db.categories.update(category.id, {
        isActive: !category.isActive,
        updatedAt: new Date().toISOString(),
      })
      await loadCategories()
    } catch (error) {
      setPageError(getErrorMessage(error))
    }
  }

  return (
    <section className="category-screen">
      <div className="category-heading">
        <div>
          <p className="eyebrow">Catalogue</p>
          <h2>Categories</h2>
          <p className="category-description">
            Organize products with English and Gujarati category names.
          </p>
        </div>
        <span className="category-count">
          {categories.filter((category) => category.isActive).length} active
        </span>
      </div>

      {pageError && <p className="form-error" role="alert">{pageError}</p>}

      <form className="category-form" onSubmit={saveCategory}>
        <h3>{editingId ? 'Edit category' : 'Add a category'}</h3>

        <div className="category-fields">
          <label>
            English name
            <input
              value={nameEn}
              onChange={(event) => setNameEn(event.target.value)}
              maxLength={100}
              placeholder="For example, Plumbing"
              disabled={isSaving}
            />
          </label>

          <label>
            Gujarati name
            <input
              value={nameGu}
              onChange={(event) => setNameGu(event.target.value)}
              maxLength={100}
              placeholder="વૈકલ્પિક"
              disabled={isSaving}
            />
          </label>
        </div>

        {formError && <p className="form-error" role="alert">{formError}</p>}

        <div className="category-buttons">
          <button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : editingId ? 'Save changes' : 'Add category'}
          </button>
          {editingId && (
            <button type="button" className="secondary-button" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className="category-list">
        <h3>Saved categories</h3>

        {isLoading ? (
          <p className="category-empty">Loading categories...</p>
        ) : categories.length === 0 ? (
          <p className="category-empty">No categories yet. Add one above.</p>
        ) : (
          categories.map((category) => (
            <article className="category-row" key={category.id}>
              <div>
                <strong>{category.nameEn}</strong>
                {category.nameGu && <p lang="gu">{category.nameGu}</p>}
                <span className={category.isActive ? 'active-label' : 'inactive-label'}>
                  {category.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="category-row-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => startEditing(category)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void toggleCategory(category)}
                >
                  {category.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  )
}

export default CategoriesPage