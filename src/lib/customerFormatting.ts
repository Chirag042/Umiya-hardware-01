export function normalizeCustomerName(value: string): string {
  return value.trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase()
}

export function normalizeCustomerPhone(value: string): string | undefined {
  const clean = value.trim()
  if (!clean) return undefined

  const normalized = clean.normalize('NFKC')

  if (!/^[+\d\s()-]+$/.test(normalized)) {
    return undefined
  }

  const digits = normalized.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15 ? digits : undefined
}

export function requireCustomerPhone(value: string): string | undefined {
  const normalized = normalizeCustomerPhone(value)

  if (value.trim() && !normalized) {
    throw new Error('Enter a valid phone number with 7 to 15 digits.')
  }

  return normalized
}
