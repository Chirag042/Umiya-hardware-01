# Umiya Hardware Business Management

A local-first business management app for the Umiya Hardware catalogue, inventory, purchasing, pricing, and sales.

## Sales & billing

The Sales & Billing module creates non-GST receipts for active products. It supports searchable product selection, editable quantities and prices, line and invoice discounts, customer details, partial or full payment, and balance-due tracking. Completing a sale atomically saves the receipt, its lines and payment, posts stock movements, and updates weighted-average inventory valuation.

Sales are blocked when stock is insufficient or unvalued, a product is archived, or a configured minimum selling price is not met. Receipts can be printed from the completed-sale confirmation. Recent receipts can be searched and opened to inspect their line items, payments, returns, and refunds. Partial or full returns restore stock at the original sale cost; any refund due is recorded separately from the original payment and is posted atomically with the return. The app does not calculate or display GST.

## Customer accounts and receivables

Named customers entered at checkout are linked to a customer account; existing accounts can be selected for new sales. The Customers & Receivables page shows each account's receipt ledger and outstanding balance. Later collections are recorded as separate payment entries, cannot exceed the remaining balance, and update only the receipt's amount-paid and balance-due fields—not its sale totals or cost of goods. Existing named receipts are linked to customer accounts when the database upgrades.

## Sales reports

The Reports page summarizes receipts by sale date and separately totals payment collections, returns, and refunds by their recorded transaction dates. It also shows current outstanding balances across receipts and the top products sold in the selected period. Gross profit and product sales are based on original receipt lines before later returns; returned goods and refunds are displayed separately.

## Development

```sh
npm run dev
npm run build
npm run lint
```

Application data is stored locally in IndexedDB in the current browser.
