import { lazy, Suspense, useState } from 'react'
import './App.css'
import './app/navigation.css'

import CategoriesPage from './features/categories/CategoriesPage'
import BrandsPage from './features/brands/BrandsPage'
import ProductTypesPage from './features/product-types/ProductTypesPage'
import ProductsPage from './features/products/ProductsPage'
import StockPage from './features/inventory/StockPage'
import PurchasesPage from './features/purchases/PurchasesPage'
import ValuationPage from './features/inventory/ValuationPage'
import PricingPage from './features/pricing/PricingPage'
import SalesPage from './features/sales/SalesPage'
import CustomersPage from './features/customers/CustomersPage'
import ReportsPage from './features/reports/ReportsPage'
import ExpensesPage from './features/expenses/ExpensesPage'
import StockAlertsPage from './features/inventory/StockAlertsPage'

const SuppliersPage = lazy(() => import('./features/suppliers/SuppliersPage'))
const CashbookPage = lazy(() => import('./features/cashbook/CashbookPage'))
const DataManagementPage = lazy(
  () => import('./features/data-management/DataManagementPage'),
)

const pages = [
  'Categories',
  'Brands',
  'Product Types',
  'Products',
  'Stock',
  'Purchases',
  'Valuation',
  'Pricing',
  'Sales & Billing',
  'Customers & Receivables',
  'Reports',
  'Expenses',
  'Suppliers & Payables',
  'Cashbook',
  'Backup & Restore',
  'Stock Alerts',
] as const

type PageName = (typeof pages)[number]

function App() {
  const [activePage, setActivePage] = useState<PageName>('Pricing')

  function renderPage() {
    switch (activePage) {
      case 'Categories':
        return <CategoriesPage />
      case 'Brands':
        return <BrandsPage />
      case 'Product Types':
        return <ProductTypesPage />
      case 'Products':
        return <ProductsPage />
      case 'Stock':
        return <StockPage />
      case 'Purchases':
        return <PurchasesPage />
      case 'Valuation':
        return <ValuationPage />
      case 'Pricing':
        return <PricingPage />
      case 'Sales & Billing':
        return <SalesPage />
      case 'Customers & Receivables':
        return <CustomersPage />
      case 'Reports':
        return <ReportsPage />
      case 'Expenses':
        return <ExpensesPage />
      case 'Suppliers & Payables':
        return (
          <Suspense fallback={<p className="catalog-description">Loading supplier payables…</p>}>
            <SuppliersPage />
          </Suspense>
        )
      case 'Cashbook':
        return (
          <Suspense fallback={<p className="catalog-description">Loading cashbook…</p>}>
            <CashbookPage />
          </Suspense>
        )
      case 'Backup & Restore':
        return (
          <Suspense fallback={<p className="catalog-description">Loading data management…</p>}>
            <DataManagementPage />
          </Suspense>
        )
      case 'Stock Alerts':
        return <StockAlertsPage />
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">UH</div>
          <div>
            <p className="eyebrow">Umiya Hardware</p>
            <h1>Business Management</h1>
          </div>
        </div>

        <span className="status">
          <span className="status-dot" aria-hidden="true" />
          Local development
        </span>
      </header>

      <nav className="app-navigation" aria-label="Main navigation">
        {pages.map((page) => (
          <button
            key={page}
            type="button"
            className={
              activePage === page
                ? 'navigation-button is-active'
                : 'navigation-button'
            }
            aria-current={activePage === page ? 'page' : undefined}
            onClick={() => setActivePage(page)}
          >
            {page}
          </button>
        ))}
      </nav>

      <main className="workspace">{renderPage()}</main>

      <footer className="footer">
        Umiya Hardware - Development environment
      </footer>
    </div>
  )
}

export default App