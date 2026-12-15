import { useState, type ChangeEvent, type FormEvent } from 'react'
import {
  createDatabaseBackup,
  restoreDatabaseBackup,
  validateDatabaseBackup,
  type DatabaseBackupValidation,
} from '../../lib/dataBackup'
import './data-management.css'

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function localDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function DataManagementPage() {
  const [backupValidation, setBackupValidation] =
    useState<DatabaseBackupValidation>()
  const [replaceConfirmed, setReplaceConfirmed] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [exportError, setExportError] = useState('')
  const [importError, setImportError] = useState('')
  const [success, setSuccess] = useState('')

  async function downloadBackup() {
    setIsExporting(true)
    setExportError('')
    setSuccess('')
    try {
      const backup = await createDatabaseBackup()
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `umiya-hardware-backup-${localDateString(new Date())}.json`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setSuccess('Backup downloaded. Store it somewhere safe.')
    } catch (failure) {
      setExportError(message(failure))
    } finally {
      setIsExporting(false)
    }
  }

  async function selectBackup(event: ChangeEvent<HTMLInputElement>) {
    setBackupValidation(undefined)
    setReplaceConfirmed(false)
    setImportError('')
    setSuccess('')
    const file = event.target.files?.[0]
    if (!file) return

    try {
      const parsed: unknown = JSON.parse(await file.text())
      setBackupValidation(validateDatabaseBackup(parsed))
    } catch (failure) {
      setImportError(message(failure))
    }
  }

  async function restoreBackup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!backupValidation || !replaceConfirmed || isRestoring) return

    setIsRestoring(true)
    setImportError('')
    setSuccess('')
    try {
      const restored = await restoreDatabaseBackup(backupValidation.backup)
      setBackupValidation(restored)
      setReplaceConfirmed(false)
      setSuccess(`Restored ${restored.totalRecords.toLocaleString('en-IN')} records.`)
    } catch (failure) {
      setImportError(
        `${message(failure)} The current local data was not replaced.`,
      )
    } finally {
      setIsRestoring(false)
    }
  }

  const nonEmptyStores = backupValidation
    ? Object.entries(backupValidation.recordCounts).filter(([, count]) => count > 0)
    : []

  return (
    <section className="data-management-page">
      <header className="data-management-heading">
        <div>
          <p className="eyebrow">Local data</p>
          <h2>Backup &amp; restore</h2>
          <p className="data-management-description">
            Save a copy of this browser’s business records or restore a compatible backup.
          </p>
        </div>
      </header>

      <div className="data-management-cards">
        <section className="data-management-card">
          <p className="eyebrow">Download</p>
          <h3>Create a backup</h3>
          <p>
            Downloads all catalogue, inventory, purchasing, sales, customer,
            supplier, expense, and payment records as JSON.
          </p>
          <p className="data-management-warning">
            The backup is not encrypted and may contain customer and business information.
            Keep the file private and secure.
          </p>
          {exportError && <p className="data-management-error" role="alert">{exportError}</p>}
          <button
            type="button"
            className="data-management-primary"
            onClick={downloadBackup}
            disabled={isExporting}
          >
            {isExporting ? 'Preparing backup…' : 'Download backup'}
          </button>
        </section>

        <form className="data-management-card" onSubmit={restoreBackup}>
          <p className="eyebrow">Upload</p>
          <h3>Restore a backup</h3>
          <p>
            Select a backup made by this app version. The file is checked before any data changes.
          </p>
          <label className="data-management-label">
            Backup file
            <input
              type="file"
              accept=".json,application/json"
              onChange={selectBackup}
            />
          </label>
          {importError && <p className="data-management-error" role="alert">{importError}</p>}
          {backupValidation && (
            <div className="data-management-preview" role="status">
              <strong>
                {backupValidation.totalRecords.toLocaleString('en-IN')} records validated
              </strong>
              <span>
                Exported {new Date(backupValidation.backup.exportedAt).toLocaleString()}
              </span>
              {nonEmptyStores.length > 0 && (
                <ul>
                  {nonEmptyStores.map(([store, count]) => (
                    <li key={store}>
                      {store}: {count.toLocaleString('en-IN')}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {backupValidation && (
            <>
              <p className="data-management-danger">
                Restoring will replace all current records in this browser with the backup.
                This cannot be undone.
              </p>
              <label className="data-management-confirm">
                <input
                  type="checkbox"
                  checked={replaceConfirmed}
                  onChange={(event) => setReplaceConfirmed(event.target.checked)}
                />
                <span>I understand and want to replace the current local data.</span>
              </label>
            </>
          )}
          <button
            type="submit"
            className="data-management-danger-button"
            disabled={!backupValidation || !replaceConfirmed || isRestoring}
          >
            {isRestoring ? 'Restoring…' : 'Restore selected backup'}
          </button>
        </form>
      </div>

      {success && <p className="data-management-success" role="status">{success}</p>}
      <p className="data-management-footnote">
        Data is stored locally in this browser. Download backups regularly and before
        changing devices or clearing browser data. Restores require the same database schema version.
      </p>
    </section>
  )
}

export default DataManagementPage
