import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './localDb'
import {
  getOperatingExpenses,
  recordOperatingExpense,
  sumOperatingExpenses,
} from './operatingExpenseService'

describe('operating expense ledger', () => {
  beforeEach(async () => {
    await db.operatingExpenses.clear()
  })

  it('records an expense once and lists it in the selected date range', async () => {
    const input = {
      id: 'rent-january',
      expenseDate: '2026-01-15',
      category: 'rent' as const,
      description: '  Shop rent ',
      payee: '  Landlord  ',
      amount: '25000',
      paymentMethod: 'bank_transfer' as const,
    }

    const result = await recordOperatingExpense(input)
    expect(result).toMatchObject({
      wasDuplicate: false,
      expense: {
        id: 'rent-january',
        expenseDate: '2026-01-15',
        description: 'Shop rent',
        payee: 'Landlord',
        amount: '25000.00',
      },
    })

    const retry = await recordOperatingExpense(input)
    expect(retry.wasDuplicate).toBe(true)
    expect(await db.operatingExpenses.count()).toBe(1)

    await recordOperatingExpense({
      ...input,
      id: 'utility-february',
      expenseDate: '2026-02-01',
      category: 'utilities',
      description: 'Electricity',
      payee: undefined,
      amount: '150.25',
      paymentMethod: 'upi',
    })
    const january = await getOperatingExpenses('2026-01-01', '2026-01-31')
    expect(january).toHaveLength(1)
    expect(sumOperatingExpenses(january)).toBe('25000.00')
  })

  it('rejects reusing an expense ID with changed details', async () => {
    const input = {
      id: 'expense-once',
      expenseDate: '2026-01-15',
      category: 'rent' as const,
      description: 'Shop rent',
      amount: '1000',
      paymentMethod: 'cash' as const,
    }
    await recordOperatingExpense(input)

    await expect(
      recordOperatingExpense({ ...input, amount: '1200' }),
    ).rejects.toThrow('An expense with this ID already exists with different details.')
    expect(await db.operatingExpenses.count()).toBe(1)
  })

  it('validates date, category, amount, and date-range order before writing', async () => {
    const input = {
      id: 'invalid-expense',
      expenseDate: '2026-02-30',
      category: 'rent' as const,
      description: 'Shop rent',
      amount: '0',
      paymentMethod: 'cash' as const,
    }

    await expect(recordOperatingExpense(input)).rejects.toThrow(
      'Choose a valid expense date.',
    )
    await expect(
      recordOperatingExpense({ ...input, expenseDate: '2026-02-28', amount: '0' }),
    ).rejects.toThrow('Amount must be greater than zero.')
    await expect(
      recordOperatingExpense({
        ...input,
        expenseDate: '2026-02-28',
        amount: '1',
        category: 'unlisted' as 'rent',
      }),
    ).rejects.toThrow('Choose a valid expense category.')
    await expect(
      getOperatingExpenses('2026-02-28', '2026-02-01'),
    ).rejects.toThrow('Start date must be on or before end date.')
    expect(await db.operatingExpenses.count()).toBe(0)
  })
})
