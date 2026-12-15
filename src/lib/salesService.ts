import Decimal from 'decimal.js'
import { db } from './localDb'
import { calculateSale, type Discount } from './salesCalculations'
import {
  normalizeCustomerName,
  requireCustomerPhone,
} from './customerFormatting'
import {
  createEmptyValuation,
  createUnvaluedOpeningStock,
  getAverageUnitCost,
  issueStockAtAverageCost,
  type InventoryValuationState,
} from './weightedAverage'
import type { Product, StockMovement } from '../types/catalog'
import type { Customer } from '../types/customer'
import type {
  PaymentMethod,
  SalePayment,
  SalesInvoice,
  SalesLine,
} from '../types/sales'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

export interface PostSaleLineInput {
  id: string
  productId: string
  quantity: string
  unitPrice: string
  discount: Discount
}

export interface PostSaleInput {
  /** Generate once for a checkout attempt and retain if retrying. */
  id: string
  customerId?: string
  customerName?: string
  customerPhone?: string
  lines: PostSaleLineInput[]
  invoiceDiscount: Discount
  amountPaid: string
  paymentMethod?: PaymentMethod
}

export interface PostSaleResult {
  invoice: SalesInvoice
  lines: SalesLine[]
  payment?: SalePayment
  stockMovements: StockMovement[]
}

function cleanOptional(value: string | undefined): string | undefined {
  const clean = value?.trim()
  return clean || undefined
}

async function getStockAndValuation(
  productId: string,
): Promise<InventoryValuationState> {
  const movements = await db.stockMovements
    .where('productId')
    .equals(productId)
    .toArray()

  const quantity = movements.reduce(
    (total, movement) => total.plus(new Amount(movement.quantityDelta)),
    new Amount(0),
  )

  if (quantity.isNegative()) {
    throw new Error('Stock movement history contains a negative balance.')
  }

  const savedValuation = await db.inventoryValuations.get(productId)

  if (savedValuation?.status === 'unvalued') {
    throw new Error(
      'This product has unvalued stock. Assign its opening value before selling it.',
    )
  }

  if (savedValuation) {
    return {
      quantityOnHand: quantity.toFixed(6),
      inventoryValue: savedValuation.inventoryValue,
      status: savedValuation.status,
    }
  }

  if (!quantity.isZero()) {
    createUnvaluedOpeningStock(quantity.toFixed(6))
    throw new Error(
      'This product has stock but no valuation record. Assign its opening value before selling it.',
    )
  }

  return createEmptyValuation()
}

export async function postSale(input: PostSaleInput): Promise<PostSaleResult> {
  const saleId = input.id.trim()
  const requestedCustomerId = input.customerId?.trim() || undefined
  const enteredCustomerName = cleanOptional(input.customerName)
  const enteredCustomerPhone = cleanOptional(input.customerPhone)
  const normalizedPhone = requireCustomerPhone(enteredCustomerPhone ?? '')

  if (!saleId) {
    throw new Error('Sale ID is required.')
  }

  if (
    !requestedCustomerId &&
    (enteredCustomerName || enteredCustomerPhone) &&
    !enteredCustomerName
  ) {
    throw new Error('Enter a customer name or select a saved customer account.')
  }

  if (input.lines.length === 0) {
    throw new Error('Add at least one product to the receipt.')
  }

  const lineIds = new Set<string>()
  const productIds = new Set<string>()

  for (const line of input.lines) {
    if (!line.id.trim() || lineIds.has(line.id)) {
      throw new Error('Sale line IDs must be present and unique.')
    }

    if (!line.productId.trim() || productIds.has(line.productId)) {
      throw new Error(
        'A product can appear only once per receipt. Combine its quantity into one line.',
      )
    }

    lineIds.add(line.id)
    productIds.add(line.productId)
  }

  const amountPaid = new Amount(input.amountPaid.trim() || '0')

  if (!amountPaid.isFinite() || amountPaid.isNegative()) {
    throw new Error('Amount paid must be a non-negative amount.')
  }

  if (amountPaid.gt(0) && !input.paymentMethod) {
    throw new Error('Select a payment method for the amount received.')
  }

  if (
    input.paymentMethod &&
    !['cash', 'upi', 'card', 'bank_transfer', 'other'].includes(input.paymentMethod)
  ) {
    throw new Error('Select a supported payment method.')
  }

  return db.transaction<PostSaleResult>(
    'rw',
    [
      db.products,
      db.pricingPolicies,
      db.inventoryValuations,
      db.stockMovements,
      db.salesInvoices,
      db.salesLines,
      db.salePayments,
      db.customers,
    ],
    async () => {
      if (await db.salesInvoices.get(saleId)) {
        throw new Error('This sale ID has already been used.')
      }

      let customer: Customer | undefined

      if (requestedCustomerId) {
        customer = await db.customers.get(requestedCustomerId)

        if (!customer) {
          throw new Error('Selected customer account was not found.')
        }
      } else if (enteredCustomerName) {
        customer = normalizedPhone
          ? await db.customers
              .where('normalizedPhone')
              .equals(normalizedPhone)
              .first()
          : (await db.customers
              .where('normalizedName')
              .equals(normalizeCustomerName(enteredCustomerName))
              .toArray()).find((record) => !record.normalizedPhone)

        if (customer && normalizedPhone) {
          if (customer.normalizedName !== normalizeCustomerName(enteredCustomerName)) {
            throw new Error(
              'This phone number belongs to another customer account. Select that account to continue.',
            )
          }
        } else if (!customer) {
          const now = new Date().toISOString()
          customer = {
            id: crypto.randomUUID(),
            name: enteredCustomerName,
            normalizedName: normalizeCustomerName(enteredCustomerName),
            phone: enteredCustomerPhone,
            normalizedPhone,
            createdAt: now,
            updatedAt: now,
          }
          await db.customers.add(customer)
        }
      }

      const prepared: {
        product: Product
        input: PostSaleLineInput
        valuation: InventoryValuationState
        averageUnitCost: string
        minimumSellingPrice?: string
      }[] = []

      for (const line of input.lines) {
        const product = await db.products.get(line.productId)

        if (!product || product.isArchived) {
          throw new Error('A selected product is missing or archived.')
        }

        const valuation = await getStockAndValuation(product.id)
        const averageUnitCost = getAverageUnitCost(valuation)

        if (averageUnitCost === null) {
          throw new Error(`${product.shopNameEn} has no valued stock available.`)
        }

        const pricingPolicy = await db.pricingPolicies.get(product.id)

        prepared.push({
          product,
          input: line,
          valuation,
          averageUnitCost,
          minimumSellingPrice: pricingPolicy?.minimumSellingPrice,
        })
      }

      const calculation = calculateSale(
        prepared.map(({ input: line, averageUnitCost, minimumSellingPrice }) => ({
          id: line.id,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          unitCost: averageUnitCost,
          minimumUnitPrice: minimumSellingPrice,
          discount: line.discount,
        })),
        input.invoiceDiscount,
        input.amountPaid,
      )

      const now = new Date().toISOString()
      const issued: {
        product: Product
        line: PostSaleLineInput
        updatedValuation: InventoryValuationState
        costOfGoods: string
      }[] = []

      for (const item of prepared) {
        const stockIssue = issueStockAtAverageCost(
          item.valuation,
          item.input.quantity,
        )

        issued.push({
          product: item.product,
          line: item.input,
          updatedValuation: stockIssue.state,
          costOfGoods: stockIssue.costOfGoods,
        })
      }

      const calculatedLines = new Map(
        calculation.lines.map((line) => [line.id, line]),
      )

      const salesLines: SalesLine[] = issued.map((item) => {
        const calculatedLine = calculatedLines.get(item.line.id)

        if (!calculatedLine) {
          throw new Error('A sale line calculation is missing.')
        }

        const actualCost = new Amount(item.costOfGoods)
        const actualProfit = new Amount(calculatedLine.netAmount).minus(actualCost)
        const quantity = new Amount(item.line.quantity)
        const unitCost = actualCost
          .div(quantity)
          .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)

        return {
          id: item.line.id,
          invoiceId: saleId,
          productId: item.product.id,
          productNameSnapshot: item.product.shopNameEn,
          skuSnapshot: item.product.sku,
          quantity: calculatedLine.quantity,
          unitSnapshot: item.product.stockUnit,
          unitPrice: calculatedLine.unitPrice,
          grossAmount: calculatedLine.grossAmount,
          lineDiscount: calculatedLine.lineDiscount,
          invoiceDiscountShare: calculatedLine.invoiceDiscountShare,
          netAmount: calculatedLine.netAmount,
          unitCostSnapshot: unitCost.toFixed(6),
          costOfGoods: actualCost.toFixed(2),
          grossProfit: actualProfit
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
            .toFixed(2),
        }
      })

      const totalCostOfGoods = salesLines.reduce(
        (total, line) => total.plus(new Amount(line.costOfGoods)),
        new Amount(0),
      )

      const grossProfit = new Amount(calculation.totalPayable)
        .minus(totalCostOfGoods)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)

      const receiptDate = now.slice(0, 10).replace(/-/g, '')
      const receiptCode = `UH-${receiptDate}-${saleId.slice(0, 8).toUpperCase()}`

      const invoice: SalesInvoice = {
        id: saleId,
        receiptCode,
        invoiceMode: 'non_gst_receipt',
        status: 'completed',
        customerId: customer?.id,
        customerName: customer?.name ?? enteredCustomerName,
        customerPhone: customer?.phone ?? enteredCustomerPhone,
        subtotalBeforeDiscounts: calculation.subtotalBeforeDiscounts,
        lineDiscountTotal: calculation.lineDiscountTotal,
        subtotalAfterLineDiscounts: calculation.subtotalAfterLineDiscounts,
        invoiceDiscountTotal: calculation.invoiceDiscountTotal,
        totalPayable: calculation.totalPayable,
        amountPaid: calculation.amountPaid,
        balanceDue: calculation.balanceDue,
        totalCostOfGoods: totalCostOfGoods.toFixed(2),
        grossProfit: grossProfit.toFixed(2),
        returnedAmount: '0.00',
        refundedAmount: '0.00',
        createdAt: now,
      }

      let payment: SalePayment | undefined

      if (new Amount(calculation.amountPaid).gt(0)) {
        if (!input.paymentMethod) {
          throw new Error('Select a payment method for the amount received.')
        }

        payment = {
          id: crypto.randomUUID(),
          invoiceId: saleId,
          amount: calculation.amountPaid,
          method: input.paymentMethod,
          createdAt: now,
        }
      }

      const stockMovements: StockMovement[] = issued.map((item) => ({
        id: crypto.randomUUID(),
        productId: item.product.id,
        movementType: 'sale',
        quantityDelta: new Amount(item.line.quantity).negated().toFixed(6),
        unit: item.product.stockUnit,
        referenceType: 'sales_invoice',
        referenceId: saleId,
        reason: `Sale ${receiptCode}`,
        occurredAt: now,
        createdAt: now,
      }))

      for (const item of issued) {
        await db.inventoryValuations.put({
          productId: item.product.id,
          inventoryValue: item.updatedValuation.inventoryValue,
          status: item.updatedValuation.status,
          updatedAt: now,
        })
      }
      await db.salesInvoices.add(invoice)
      await db.salesLines.bulkAdd(salesLines)

      if (payment) {
        await db.salePayments.add(payment)
      }

      await db.stockMovements.bulkAdd(stockMovements)

      return { invoice, lines: salesLines, payment, stockMovements }
    },
  )
}