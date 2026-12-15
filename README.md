# Umiya Hardware Business Management

A local-first business management app for the Umiya Hardware catalogue, inventory, purchasing, pricing, sales, and operating expenses.

## Sales & billing

The Sales & Billing module creates non-GST receipts for active products. It supports searchable product selection, editable quantities and prices, line and invoice discounts, customer details, partial or full payment, and balance-due tracking. Completing a sale atomically saves the receipt, its lines and payment, posts stock movements, and updates weighted-average inventory valuation.

Sales are blocked when stock is insufficient or unvalued, a product is archived, or a configured minimum selling price is not met. Receipts can be printed from the completed-sale confirmation. Recent receipts can be searched and opened to inspect their line items, payments, returns, and refunds. Partial or full returns restore stock at the original sale cost; any refund due is recorded separately from the original payment and is posted atomically with the return. The app does not calculate or display GST.

## Customer accounts and receivables

Named customers entered at checkout are linked to a customer account; existing accounts can be selected for new sales. The Customers & Receivables page shows each account's receipt ledger and outstanding balance. Later collections are recorded as separate payment entries, cannot exceed the remaining balance, and update only the receipt's amount-paid and balance-due fields—not its sale totals or cost of goods. Existing named receipts are linked to customer accounts when the database upgrades.

## Sales reports

The Reports page summarizes receipts by sale date and separately totals payment collections, returns, and refunds by their recorded transaction dates. It also shows current outstanding balances across receipts and the top products sold in the selected period. Gross profit before returns uses original receipt values; gross profit after returns adjusts for returned goods and their restored stock cost. Net operating result subtracts operating expenses and is a management summary before taxes and other non-operating items.

## Operating expenses

The Expenses page records day-to-day operating expenses by date, category, payee, amount, and payment method. These are stored separately from purchase expenses allocated to inventory landed cost. Expenses appear in the selected-period ledger and are included in the Reports summary.

## Supplier accounts and payables

Posted purchases are linked to supplier accounts using normalized supplier names; existing purchase records are linked during the database upgrade. The Suppliers & Payables page shows each supplier's posted invoices, payments, and outstanding balances. Later payments are recorded against an invoice, cannot exceed its remaining balance, and do not change inventory valuation. Payables use the purchase line values plus entered invoice tax; separately allocated freight and landed costs remain inventory costs rather than supplier invoice amounts.

Purchase returns can be posted from the supplier ledger for purchased stock quantities. Each return requires a unique ID, verifies the remaining purchase quantity and stock unit, removes stock with weighted-average valuation, and creates an idempotent supplier credit that reduces the invoice payable. Returns do not change later supplier payments retroactively.

Additional purchase costs can be allocated by purchase value, stock quantity, weight, volume, equally per line, or manually. Products can optionally store kilograms and litres per purchase unit for weight- and volume-based allocation; each line's basis is calculated from its purchase quantity. A missing measurement blocks posting when that allocation method is selected.

## Cashbook

The Cashbook combines recorded sale collections, supplier payments, operating expenses, and customer refunds for a selected date range. It reports money received, money paid, and net movement; it is not a bank or cash balance because no opening balance is recorded. Credit sales, unpaid supplier invoices, and returns without an actual refund are not counted as cash transactions.

## Backup and restore

The Backup & Restore page exports all local IndexedDB tables into a versioned JSON backup. Restores validate schema, records, unique keys, and core relationships before replacing local data in one transaction. Backups are not encrypted; protect downloaded files because they contain business and customer information. Restore supports the same database schema version only.

## Stock alerts

The Stock Alerts page compares active products against current movement-ledger quantities and each product’s configured minimum stock quantity. It shows out-of-stock and below-minimum statuses, reorder shortage, and valuation status.

## Development

```sh
npm run dev
npm run build
npm run lint
```

Application data is stored locally in IndexedDB in the current browser.
