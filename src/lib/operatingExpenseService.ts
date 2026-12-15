import Decimal from 'decimal.js'
import { db } from './localDb'
import type { OperatingExpense, OperatingExpenseCategory } from '../types/operatingExpense'
import type { PaymentMethod } from '../types/sales'

const Amount = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const moneyPattern = /^\d+(?:\.\d{1,2})?$/
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const categories: OperatingExpenseCategory[] = [
  'rent',
  'utilities',
  'wages',
  'transport',
  'maintenance',
  'office_supplies',
  'marketing',
  'bank_charges',
  'other',
]
const paymentMethods: PaymentMethod[] = [
  'cash',
  'upi',
  'card',
  'bank_transfer',
  'other',
]

export interface RecordOperatingExpenseInput {
  id: string
  expenseDate: string
  category: OperatingExpenseCategory
  description: string
  payee?: string
  amount: string
  paymentMethod: PaymentMethod
}

export interface RecordOperatingExpenseResult {
  expense: OperatingExpense
  wasDuplicate: boolean
}

function isValidDate(value: string): boolean {
  if (!datePattern.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

function normalizeInput(input: RecordOperatingExpenseInput): Omit<
  OperatingExpense,
  'createdAt'
> {
  const id = input.id.trim()
  const description = input.description.trim().normalize('NFKC')
  const payee = input.payee?.trim().normalize('NFKC') || undefined
  const cleanAmount = input.amount.trim()

  if (!id || id.length > 200) {
    throw new Error('Expense ID is required.')
  }
  if (!isValidDate(input.expenseDate)) {
    throw new Error('Choose a valid expense date.')
  }
  if (!categories.includes(input.category)) {
    throw new Error('Choose a valid expense category.')
  }
  if (!description || description.length > 200) {
    throw new Error('Enter a description up to 200 characters.')
  }
  if (payee && payee.length > 150) {
    throw new Error('Payee must be 150 characters or fewer.')
  }
  if (!moneyPattern.test(cleanAmount)) {
    throw new Error('Amount must be greater than zero with up to 2 decimals.')
  }
  const amount = new Amount(cleanAmount)
  if (!amount.isFinite() || !amount.gt(0)) {
    throw new Error('Amount must be greater than zero.')
  }
  if (!paymentMethods.includes(input.paymentMethod)) {
    throw new Error('Choose a valid payment method.')
  }

  return {
    id,
    expenseDate: input.expenseDate,
    category: input.category,
    description,
    payee,
    amount: amount.toFixed(2),
    paymentMethod: input.paymentMethod,
  }
}

function matchesExpense(
  existing: OperatingExpense,
  input: Omit<OperatingExpense, 'createdAt'>,
): boolean {
  return (
    existing.id === input.id &&
    existing.expenseDate === input.expenseDate &&
    existing.category === input.category &&
    existing.description === input.description &&
    existing.payee === input.payee &&
    existing.amount === input.amount &&
    existing.paymentMethod === input.paymentMethod
  )
}

function validateDateRange(startDate: string, endDate: string): void {
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    throw new Error('Choose a valid start and end date.')
  }
  if (startDate > endDate) {
    throw new Error('Start date must be on or before end date.')
  }
}

export async function recordOperatingExpense(
  input: RecordOperatingExpenseInput,
): Promise<RecordOperatingExpenseResult> {
  const normalized = normalizeInput(input)

  return db.transaction('rw', db.operatingExpenses, async () => {
    const existing = await db.operatingExpenses.get(normalized.id)
    if (existing) {
      if (!matchesExpense(existing, normalized)) {
        throw new Error(
          'An expense with this ID already exists with different details.',
        )
      }
      return { expense: existing, wasDuplicate: true }
    }

    const expense: OperatingExpense = {
      ...normalized,
      createdAt: new Date().toISOString(),
    }
    await db.operatingExpenses.add(expense)
    return { expense, wasDuplicate: false }
  })
}

export async function getOperatingExpenses(
  startDate: string,
  endDate: string,
): Promise<OperatingExpense[]> {
  validateDateRange(startDate, endDate)
  const expenses = await db.operatingExpenses
    .where('expenseDate')
    .between(startDate, endDate, true, true)
    .toArray()
  return expenses.sort(
    (left, right) =>
      right.expenseDate.localeCompare(left.expenseDate) ||
      right.createdAt.localeCompare(left.createdAt),
  )
}

export function sumOperatingExpenses(
  expenses: OperatingExpense[],
): string {
  return expenses
    .reduce(
      (total, expense) => total.plus(new Amount(expense.amount)),
      new Amount(0),
    )
    .toFixed(2)
}
